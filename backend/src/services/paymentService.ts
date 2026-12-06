import {stripe} from "../config/stripe.js";
import {prisma} from "../config/database.js";
import {findActivePlanById} from "../repositories/planRepository.js";
import {findCompanySubscription} from "../repositories/subscriptionRepository.js";
import {markPaymentExpiredBySessionId, reserveNewSubscriptionPayment, reserveRenewalPayment, reservePlanChangePayment, updatePaymentCheckoutSessionId} from "../repositories/paymentRepository.js";
import {getSubscriptionRenewalEligibility} from "./subscriptionService.js";

const getPaidPlanAmount = (price: unknown): {planPrice: number; amountInPaise: number;} => {
  const planPrice = Number(price);
  const amountInPaise = Math.round(planPrice * 100);
  if (!Number.isFinite(planPrice) || !Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
    throw new Error("Invalid paid plan price");
  }
  return {
    planPrice,
    amountInPaise,
  };
};
const getFrontendUrl = (): string => {
  const frontendUrl = process.env.FRONTEND_URL;
  if (!frontendUrl) {
    throw new Error("FRONTEND_URL is not configured");
  }
  return frontendUrl.replace(/\/+$/, "");
};

const validateReservedPayment = (
  payment: {
    planId: string;
    amount: unknown;
    currency: string;
    status: string;
  },
  planId: string,
  planPrice: number,
  paymentType: string
): void => {
  if (payment.planId !== planId) {
    throw new Error(`You already have a pending ${paymentType} checkout for another plan. Complete or expire it before selecting another plan.`);
  }
  if (Number(payment.amount) !== planPrice || payment.currency.toLowerCase() !== "inr") {
    throw new Error(`Your previous ${paymentType} payment has outdated pricing. Please contact support.`);
  }
  if (payment.status === "REVIEW_REQUIRED") {
    throw new Error(`Your previous ${paymentType} payment requires review. Please contact support.`);
  }
  if (payment.status !== "PENDING") {
    throw new Error(`Your ${paymentType} payment is not available for checkout. Please try again.`);
  }
};

const reserveNewCheckoutPayment = async (companyId: string, planId: string, planPrice: number) => {
  const payment = await reserveNewSubscriptionPayment({
    companyId,
    planId,
    amount: planPrice,
    currency: "inr",
  });
  validateReservedPayment(payment, planId, planPrice, "new subscription");
  return payment;
};

const reserveRenewalCheckoutPayment = async (companyId: string, subscriptionId: string, planId: string, planPrice: number) => {
  const payment = await reserveRenewalPayment({
    companyId,
    subscriptionId,
    planId,
    amount: planPrice,
    currency: "inr",
  });
  validateReservedPayment(payment, planId, planPrice, "renewal");
  return payment;
};

const reservePlanChangeCheckoutPayment = async (companyId: string, subscriptionId: string, planId: string, planPrice: number) => {
  const payment = await reservePlanChangePayment({
    companyId,
    subscriptionId,
    planId,
    amount: planPrice,
    currency: "inr",
  });
  validateReservedPayment(payment, planId, planPrice, "plan change");
  return payment;
};

const linkCheckoutSessionToPayment = async (paymentId: string, sessionId: string): Promise<void> => {
  const linkedPayment = await updatePaymentCheckoutSessionId(paymentId, sessionId);
  if (linkedPayment.count === 1) {
    return;
  }
  const currentPayment = await prisma.payment.findUnique({
    where: {id: paymentId},
    select: {stripeCheckoutSessionId: true},
  });
  if (currentPayment?.stripeCheckoutSessionId !== sessionId) {
    throw new Error(`Failed to link Checkout Session ${sessionId} to payment ${paymentId}`);
  }
};

const expirePreviousCheckoutSession = async (sessionId: string, paymentType: string): Promise<void> => {
  const result = await markPaymentExpiredBySessionId(sessionId);
  if (result.count !== 1) {
    throw new Error(`The previous ${paymentType} payment state changed. Please refresh and try again.`);
  }
};

export const createCheckoutSession = async (companyId: string, planId: string) => {
  const plan = await findActivePlanById(planId);
  if (!plan) {
    throw new Error("Plan not found or inactive");
  }
  const { planPrice, amountInPaise } = getPaidPlanAmount(plan.price);
  const existingSubscription = await findCompanySubscription(companyId);
  if (existingSubscription) {
    throw new Error("Your company already has an active subscription. Use the renewal or plan-change flow.");
  }
  const frontendUrl = getFrontendUrl();
  let payment = await reserveNewCheckoutPayment(companyId, plan.id, planPrice);
  if (payment.stripeCheckoutSessionId) {
    const existingSession = await stripe.checkout.sessions.retrieve(payment.stripeCheckoutSessionId);
    if (existingSession.status === "open" && existingSession.url) {
      return {
        paymentId: payment.id,
        sessionId: existingSession.id,
        checkoutUrl: existingSession.url,
      };
    }
    if (existingSession.status === "expired") {
      await expirePreviousCheckoutSession(existingSession.id, "new subscription");
      payment = await reserveNewCheckoutPayment(companyId, plan.id, planPrice);
    } else {
      throw new Error("Your previous payment is processing. Please wait before trying again.");
    }
  }
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: {
              name: plan.name,
              description: plan.description ?? undefined,
            },
            unit_amount: amountInPaise,
          },
          quantity: 1,
        },
      ],
      client_reference_id: companyId,
      metadata: {
        paymentId: payment.id,
        companyId,
        planId: plan.id,
        purpose: "NEW_SUBSCRIPTION",
      },
      payment_intent_data: {
        metadata: {
          paymentId: payment.id,
          companyId,
          planId: plan.id,
          purpose: "NEW_SUBSCRIPTION",
        },
      },
      success_url: `${frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/payment/cancelled`,
    },
    {
      idempotencyKey: `checkout_new_${payment.id}`,
    }
  );
  if (!session.id || !session.url) {
    throw new Error("Failed to create Stripe Checkout Session");
  }
  await linkCheckoutSessionToPayment(payment.id, session.id);
  return {
    paymentId: payment.id,
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

export const createRenewalCheckoutSession = async (companyId: string, subscriptionId: string, newPlanId: string) => {
  const eligibility = await getSubscriptionRenewalEligibility(companyId, subscriptionId);
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason ?? "Subscription renewal is not available");
  }
  const currentSubscription = eligibility.subscription;
  const plan = await findActivePlanById(newPlanId);
  if (!plan) {
    throw new Error("Plan not found or inactive");
  }
  const { planPrice, amountInPaise } = getPaidPlanAmount(plan.price);
  const frontendUrl = getFrontendUrl();
  const existingRenewalSubscription = await prisma.subscription.findFirst({
    where: {renewedFromSubscriptionId: currentSubscription.id},
  });
  if (existingRenewalSubscription) {
    throw new Error("This subscription has already been renewed. Please use the latest subscription.");
  }
  let payment = await reserveRenewalCheckoutPayment(companyId, currentSubscription.id, plan.id, planPrice);
  if (payment.stripeCheckoutSessionId) {
    const existingSession = await stripe.checkout.sessions.retrieve(payment.stripeCheckoutSessionId);
    if (existingSession.status === "open" && existingSession.url) {
      return {
        paymentId: payment.id,
        sessionId: existingSession.id,
        checkoutUrl: existingSession.url,
      };
    }
    if (existingSession.status === "expired") {
      await expirePreviousCheckoutSession(existingSession.id, "renewal");
      payment = await reserveRenewalCheckoutPayment(companyId, currentSubscription.id, plan.id, planPrice);
    } else {
      throw new Error("Your previous renewal payment is processing. Please wait before trying again.");
    }
  }
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: {
              name: `${plan.name} - Subscription Renewal`,
              description: plan.description ?? undefined,
            },
            unit_amount: amountInPaise,
          },
          quantity: 1,
        },
      ],
      client_reference_id: companyId,
      metadata: {
        paymentId: payment.id,
        companyId,
        planId: plan.id,
        purpose: "RENEWAL",
        renewalForSubscriptionId: currentSubscription.id,
      },
      payment_intent_data: {
        metadata: {
          paymentId: payment.id,
          companyId,
          planId: plan.id,
          purpose: "RENEWAL",
          renewalForSubscriptionId: currentSubscription.id,
        },
      },
      success_url: `${frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/payment/cancelled`,
    },
    {
      idempotencyKey: `checkout_renewal_${payment.id}`,
    }
  );
  if (!session.id || !session.url) {
    throw new Error("Failed to create Stripe Checkout Session");
  }
  await linkCheckoutSessionToPayment(payment.id, session.id);
  return {
    paymentId: payment.id,
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

export const createPlanChangeCheckoutSession = async (companyId: string, newPlanId: string) => {
  const newPlan = await findActivePlanById(newPlanId);
  if (!newPlan) {
    throw new Error("Plan not found or inactive");
  }
  const { planPrice, amountInPaise } = getPaidPlanAmount(newPlan.price);
  const currentSubscription = await findCompanySubscription(companyId);
  if (!currentSubscription) {
    throw new Error("No active subscription found. Use the new subscription flow instead.");
  }
  if (currentSubscription.planId === newPlan.id) {
    throw new Error("Your company is already subscribed to this plan");
  }
  if (currentSubscription.cancelAtPeriodEnd) {
    throw new Error("Your subscription is scheduled for cancellation. Plan changes are not available.");
  }
  const now = new Date();
  const futureSubscription = await prisma.subscription.findFirst({
    where: {
      companyId,
      status: {in: ["ACTIVE", "TRIAL"]},
      startDate: {gt: now},
    },
    select: {
      id: true,
    },
  });
  if (futureSubscription) {
    throw new Error("Your company already has a paid future subscription. Plan changes are unavailable until that subscription starts.");
  }
  const frontendUrl = getFrontendUrl();
  let payment = await reservePlanChangeCheckoutPayment(companyId, currentSubscription.id, newPlan.id, planPrice);
  if (payment.stripeCheckoutSessionId) {
    const existingSession = await stripe.checkout.sessions.retrieve(payment.stripeCheckoutSessionId);
    if (existingSession.status === "open" && existingSession.url) {
      return {
        paymentId: payment.id,
        sessionId: existingSession.id,
        checkoutUrl: existingSession.url,
      };
    }
    if (existingSession.status === "expired") {
      await expirePreviousCheckoutSession(existingSession.id, "plan-change");
      payment = await reservePlanChangeCheckoutPayment(companyId, currentSubscription.id, newPlan.id, planPrice);
    } else {
      throw new Error("Your previous plan-change payment is processing. Please wait before trying again.");
    }
  }
  let sessionId: string | null = null;
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency: "inr",
              product_data: {
                name: `${newPlan.name} - Plan Change`,
                description: newPlan.description ?? undefined,
              },
              unit_amount: amountInPaise,
            },
            quantity: 1,
          },
        ],
        client_reference_id: companyId,
        metadata: {
          paymentId: payment.id,
          companyId,
          planId: newPlan.id,
          purpose: "PLAN_CHANGE",
          planChangeForSubscriptionId: currentSubscription.id,
        },
        payment_intent_data: {
          metadata: {
            paymentId: payment.id,
            companyId,
            planId: newPlan.id,
            purpose: "PLAN_CHANGE",
            planChangeForSubscriptionId: currentSubscription.id,
          },
        },
        success_url: `${frontendUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendUrl}/payment/cancelled`,
      },
      {
        idempotencyKey: `checkout_plan_change_${payment.id}`,
      }
    );
    if (!session.id || !session.url) {
      throw new Error("Failed to create Stripe Checkout Session");
    }
    sessionId = session.id;
    await linkCheckoutSessionToPayment(payment.id, session.id);
    return {
      paymentId: payment.id,
      sessionId: session.id,
      checkoutUrl: session.url,
    };
  } catch (error) {
    if (sessionId) {
      try {
        await stripe.checkout.sessions.expire(sessionId);
      } catch (expireError) {
        console.error("Failed to expire orphaned plan-change checkout:",
          {
            sessionId,
            expireError,
          }
        );
      }
      await prisma.payment.updateMany({
        where: {
          id: payment.id,
          status: "PENDING",
        },
        data: {
          status: "FAILED",
        },
      });
    }
    throw error;
  }
};