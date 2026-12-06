import type Stripe from "stripe";
import {prisma} from "../config/database.js";
import {findPaymentByCheckoutSessionId, findPaymentById, markPaymentReviewRequired} from "../repositories/paymentRepository.js";
import {findActivePlanById} from "../repositories/planRepository.js";

interface CheckoutProcessingOptions {
  allowReviewRequired?: boolean;
}

export const handleCheckoutSessionCompleted = async (session: Stripe.Checkout.Session, options: CheckoutProcessingOptions = {}
): Promise<void> => {
  if (session.payment_status !== "paid") {
    return;
  }
  const metadata = session.metadata;
  let payment = await findPaymentByCheckoutSessionId(session.id);
  if (!payment && metadata?.paymentId) {
    payment = await findPaymentById(metadata.paymentId);
  }
  if (!payment) {
    if (!metadata?.paymentId) {
      console.warn("Ignoring Checkout Session without EliteFlow payment metadata:", session.id);
      return;
    }
    throw new Error(`Payment record not found for session ${session.id}, paymentId ${metadata.paymentId}`);
  }
  if (payment.stripeCheckoutSessionId && payment.stripeCheckoutSessionId !== session.id) {
    throw new Error(`Payment ${payment.id} is already linked to another Checkout Session`);
  }
  if (metadata?.paymentId && metadata.paymentId !== payment.id) {
    throw new Error("Checkout Session payment ID does not match payment");
  }
  if (payment.status === "SUCCESS") {
    if (payment.stripeCheckoutSessionId !== session.id) {
      throw new Error(`Payment ${payment.id} is already successful with a different Checkout Session`);
    }
    if (!payment.subscriptionId) {
      throw new Error(`Payment ${payment.id} is successful but has no associated subscription`);
    }
    return;
  }
  if (payment.status === "REVIEW_REQUIRED" && !options.allowReviewRequired) {
    throw new Error(`Payment ${payment.id} requires review before it can be processed`);
  }
  if (payment.status !== "PENDING" && payment.status !== "REVIEW_REQUIRED") {
    throw new Error(`Payment ${payment.id} cannot be processed from status ${payment.status}`);
  }
  if (metadata?.paymentId !== payment.id || metadata?.companyId !== payment.companyId || metadata?.planId !== payment.planId ||
    metadata?.purpose !== payment.purpose || (payment.purpose === "RENEWAL" && metadata?.renewalForSubscriptionId !==
        payment.renewalForSubscriptionId) || (payment.purpose === "PLAN_CHANGE" && metadata?.planChangeForSubscriptionId !==
        payment.planChangeForSubscriptionId)
  ) {
    throw new Error("Checkout Session metadata does not match payment");
  }
  const plan = await findActivePlanById(payment.planId);
  if (!plan) {
    throw new Error("The purchased plan is no longer active");
  }
  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (session.amount_total !== expectedAmount || session.currency?.toLowerCase() !== payment.currency.toLowerCase()
  ) {
    throw new Error("Stripe payment amount or currency does not match");
  }
  const now = new Date();
  const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(
          hashtextextended(
            ${`subscription_lifecycle:${payment.companyId}`},
            0
          )
        )
      `;
      const claimedPayment = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: options.allowReviewRequired ? { in: ["PENDING", "REVIEW_REQUIRED"] } : "PENDING",
        },
        data: {
          status: "SUCCESS",
          paidAt: now,
          stripeCheckoutSessionId: session.id,
          ...(paymentIntentId && {
            stripePaymentIntentId: paymentIntentId,
          }),
        },
      });
      if (claimedPayment.count === 0) {
        const latestPayment = await tx.payment.findUnique({
          where: {
            id: payment.id,
          },
        });
        if (latestPayment?.status === "SUCCESS" && latestPayment.stripeCheckoutSessionId === session.id && latestPayment.subscriptionId
        ) {
          return;
        }
        throw new Error(`Payment ${payment.id} could not be claimed. Current status: ${latestPayment?.status ?? "NOT_FOUND"}`);
      }
      let startDate = now;
      if (payment.purpose === "RENEWAL") {
        if (!payment.renewalForSubscriptionId) {
          throw new Error("Renewal subscription reference is missing");
        }
        const currentSubscription = await tx.subscription.findFirst({
          where: {
            id: payment.renewalForSubscriptionId,
            companyId: payment.companyId,
            status: {in: ["ACTIVE", "TRIAL"]},
            startDate: {lte: now},
            endDate: {gt: now},
          },
        });
        if (!currentSubscription) {
          throw new Error("Renewal subscription not found; payment requires review");
        }
        if (currentSubscription.cancelAtPeriodEnd) {
          throw new Error("Subscription is scheduled for cancellation. Renewal payment requires review.");
        }
        if (!currentSubscription.endDate) {
          throw new Error("Subscription expiry date is missing; payment requires review.");
        }
        const existingRenewal = await tx.subscription.findFirst({
          where: {renewedFromSubscriptionId: currentSubscription.id},
        });
        if (existingRenewal) {
          throw new Error("A renewal period already exists for this subscription. Payment requires review.");
        }
        startDate = currentSubscription.endDate > now ? currentSubscription.endDate : now;
      }
      else if (payment.purpose === "PLAN_CHANGE") {
        if (!payment.planChangeForSubscriptionId) {
          throw new Error("Plan-change subscription reference is missing");
        }
        const currentSubscription = await tx.subscription.findFirst({
          where: {
            id: payment.planChangeForSubscriptionId,
            companyId: payment.companyId,
            status: {in: ["ACTIVE", "TRIAL"]},
            startDate: {lte: now},
            endDate: {gt: now},
          },
        });
        if (!currentSubscription) {
          throw new Error("The current subscription is no longer valid. Payment requires review.");
        }
        if (currentSubscription.cancelAtPeriodEnd) {
          throw new Error("The current subscription is scheduled for cancellation. Payment requires review.");
        }
        if (currentSubscription.planId === payment.planId) {
          throw new Error("The company is already subscribed to the requested plan. Payment requires review.");
        }
        const futureSubscription = await tx.subscription.findFirst({
          where: {
            companyId: payment.companyId,
           status: {in: ["ACTIVE", "TRIAL"]},
            startDate: {gt: now},
          },
          select: {id: true},
        });
        if (futureSubscription) {
          throw new Error("A future subscription already exists. The plan change cannot be completed. Payment requires review.");
        }
        const cancelledSubscription = await tx.subscription.updateMany({
          where: {
            id: currentSubscription.id,
            companyId: payment.companyId,
            status: {in: ["ACTIVE", "TRIAL"]},
            startDate: {lte: now},
            endDate: {gt: now},
            cancelAtPeriodEnd: false,
          },
          data: {status: "CANCELLED"},
        });
        if (cancelledSubscription.count !== 1) {
          throw new Error("The current subscription changed during plan processing. Payment requires review.");
        }
        startDate = now;
      }
      else if (payment.purpose === "NEW_SUBSCRIPTION") {
        const activeSubscriptions = await tx.subscription.findMany({
          where: {
            companyId: payment.companyId,
            status: {in: ["ACTIVE", "TRIAL"]},
            startDate: {lte: now},
            OR: [{endDate: null},{endDate: {gt: now}}],
          },
          select: {id: true},
        });
        if (activeSubscriptions.length > 0) {
          throw new Error("Company already has an active subscription. Payment requires review.");
        }
        startDate = now;
      } else {
        throw new Error(`Unsupported payment purpose: ${payment.purpose}`);
      }
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + plan.durationDays);
      const subscription = await tx.subscription.create({
        data: {
          companyId: payment.companyId,
          planId: payment.planId,
          status: "ACTIVE",
          startDate,
          endDate,
          ...(payment.purpose === "RENEWAL" && {
            renewedFromSubscriptionId:
              payment.renewalForSubscriptionId,
          }),
        },
      });
      await tx.payment.update({
        where: {
          id: payment.id,
        },
        data: {
          subscriptionId: subscription.id,
        },
      });
      await tx.company.updateMany({
        where: {
          id: payment.companyId,
          isSuspended: false,
        },
        data: {
          isActive: true,
        },
      });
      await tx.user.updateMany({
        where: {
          companyId: payment.companyId,
          status: "INACTIVE",
          deactivationReason: "SUBSCRIPTION_EXPIRED",
          deletedAt: null,
        },
        data: {
          status: "ACTIVE",
          deactivationReason: null,
        },
      });
    });
  } catch (error) {
    try {
      await markPaymentReviewRequired(
        payment.id,
        paymentIntentId
      );
    } catch (recoveryError) {
      console.error("Failed to mark payment for review:", {
        paymentId: payment.id,
        sessionId: session.id,
        recoveryError,
      });
    }
    throw error;
  }
};