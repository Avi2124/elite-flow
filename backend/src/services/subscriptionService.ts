import { prisma } from "../config/database.js";
import {createSubscription, findCompanySubscription, findPlanByIdForSubscription, findCompanySubscriptions,
  cancelSubscription, expireCompanySubscriptions, findCompanySubscriptionById} from "../repositories/subscriptionRepository.js";

export const createCompanySubscription = async (companyId: string, planId: string) => {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${`subscription_lifecycle:${companyId}`}, 0)
      )
    `;
    const company = await tx.company.findUnique({
      where: { id: companyId },
      select: {
        id: true,
        trialUsedAt: true,
        isSuspended: true,
      },
    });
    if (!company) {
      throw new Error("Company not found");
    }
    if (company.isSuspended) {
      throw new Error("Suspended companies cannot start a trial");
    }
    if (company.trialUsedAt) {
      throw new Error("Your company has already used its trial");
    }
    const plan = await tx.plan.findFirst({
      where: {id: planId, isActive: true},
    });
    if (!plan) {
      throw new Error("Trial plan not found or inactive");
    }
    if (Number(plan.price) !== 0) {
      throw new Error("Only a free trial plan can be used here");
    }
    if (plan.durationDays <= 0) {
      throw new Error("Trial duration must be greater than zero");
    }
    const existingSubscription = await tx.subscription.findFirst({
      where: {
        companyId,
        status: { in: ["ACTIVE", "TRIAL"] },
        OR: [
          { endDate: null },
          { endDate: { gt: now } },
        ],
      },
      select: { id: true },
    });
    if (existingSubscription) {
      throw new Error("Company already has an active subscription");
    }
    const trialClaim = await tx.company.updateMany({
      where: {
        id: companyId,
        trialUsedAt: null,
        isSuspended: false,
      },
      data: {
        trialUsedAt: now,
        isActive: true,
      },
    });
    if (trialClaim.count !== 1) {
      throw new Error("Your company has already used its trial");
    }
    const endDate = new Date(now);
    endDate.setDate(endDate.getDate() + plan.durationDays);
    return tx.subscription.create({
      data: {
        companyId,
        planId: plan.id,
        status: "TRIAL",
        startDate: now,
        endDate,
      },
      include: {
        plan: true,
      },
    });
  });
};

export const getCompanySubscription = async (companyId: string) => {
  const subscription = await findCompanySubscription(companyId);
  if (!subscription) {
    throw new Error("No active subscription found for this company");
  }
  return subscription;
};

export const getCompanySubscriptionHistory = async (companyId: string) => {
  return findCompanySubscriptions(companyId);
};

// export const changeCompanyPlan = async (companyId: string, planId: string) => {
//   const subscription = await findCompanySubscription(companyId);
//   if (!subscription) {
//     throw new Error("No active subscription found for this company");
//   }
//   const plan = await findPlanByIdForSubscription(planId);
//   if (!plan) {
//     throw new Error("Plan not found or inactive");
//   }
//   const startDate = new Date();
//   const endDate = new Date(startDate);
//   endDate.setDate(endDate.getDate() + plan.durationDays);
//   return updateSubscriptionPlan(subscription.id, {
//     planId: plan.id,
//     startDate,
//     endDate,
//     status: "ACTIVE",
//   });
// };

export const changeCompanyPlan = async (_companyId: string, _planId: string): Promise<never> => {
  throw new Error("Direct plan changes are temporarily disabled. " + "Plan changes must use the Stripe Checkout payment flow.");
};

export const cancelCompanySubscription = async (companyId: string) => {
  const subscription = await findCompanySubscription(companyId);
  if (!subscription) {
    throw new Error("No active subscription found for this company");
  }
  if (subscription.cancelAtPeriodEnd) {
    throw new Error("Subscription cancellation is already scheduled");
  }
  if (!subscription.endDate) {
    throw new Error("Subscription expiry date is missing");
  }
  if (subscription.endDate <= new Date()) {
    throw new Error("Subscription has already expired");
  }
  return cancelSubscription(subscription.id);
};

export const requireActiveSubscription = async (companyId: string) => {
  const subscription = await findCompanySubscription(companyId);
  if (!subscription) {
    throw new Error("Your company does not have an active subscription");
  }
  if (subscription.endDate && subscription.endDate <= new Date()) {
    throw new Error("Your company subscription has expired");
  }
  return subscription;
};

export const expireSubscriptions = async () => {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const dueSubscriptions = await tx.subscription.findMany({
      where: {
        status: { in: ["ACTIVE", "TRIAL"] },
        endDate: {
          not: null,
          lte: now,
        },
      },
      select: {
        companyId: true,
      },
    });
    const affectedCompanyIds = [...new Set(dueSubscriptions.map((subscription) => subscription.companyId))];
    await tx.subscription.updateMany({
      where: {
        status: { in: ["ACTIVE", "TRIAL"] },
        cancelAtPeriodEnd: true,
        endDate: {
          not: null,
          lte: now,
        },
      },
      data: {
        status: "CANCELLED",
      },
    });
    await tx.subscription.updateMany({
      where: {
        status: { in: ["ACTIVE", "TRIAL"] },
        cancelAtPeriodEnd: false,
        endDate: {
          not: null,
          lte: now,
        },
      },
      data: {
        status: "EXPIRED",
      },
    });
    for (const companyId of affectedCompanyIds) {
      const validSubscription = await tx.subscription.findFirst({
        where: {
          companyId,
          status: { in: ["ACTIVE", "TRIAL"] },
          startDate: { lte: now },
          OR: [
            { endDate: null },
            { endDate: { gt: now } },
          ],
        },
        select: {
          id: true,
        },
      });
      if (validSubscription) {
        continue;
      }
      await tx.user.updateMany({
        where: {
          companyId,
          role: "USER",
          status: "ACTIVE",
          deletedAt: null,
        },
        data: {
          status: "INACTIVE",
          deactivationReason: "SUBSCRIPTION_EXPIRED",
        },
      });
    }
  });
};

export const getSubscriptionRenewalEligibility = async (companyId: string, subscriptionId: string) => {
  const subscription = await findCompanySubscriptionById(subscriptionId, companyId);
  if (!subscription) {
    throw new Error("Subscription not found for this company");
  }
  if (!subscription.endDate) {
    return {
      eligible: false,
      reason: "Subscription expiry date is missing",
      subscription,
      renewalOpensAt: null,
    };
  }
  const now = new Date();
  const renewalOpensAt = new Date(subscription.endDate);
  renewalOpensAt.setDate(renewalOpensAt.getDate() - 7);
  if (subscription.startDate > now || subscription.endDate <= now) {
    return {
      eligible: false,
      reason: "This subscription is not currently active",
      subscription,
      renewalOpensAt,
    };
  }
  if (subscription.cancelAtPeriodEnd) {
    return {
      eligible: false,
      reason: "This subscription is scheduled for cancellation and cannot be renewed",
      subscription,
      renewalOpensAt,
    };
  }
  if (now < renewalOpensAt) {
    return {
      eligible: false,
      reason: "Renewal opens 7 days before the expiry date",
      subscription,
      renewalOpensAt,
    };
  }
  return {
    eligible: true,
    reason: null,
    subscription,
    renewalOpensAt,
  };
};