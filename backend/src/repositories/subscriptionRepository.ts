import { prisma } from "../config/database.js";

export const createSubscription = async (data: {
  companyId: string;
  planId: string;
  status: "TRIAL" | "ACTIVE";
  startDate: Date;
  endDate: Date;
}) => {
  return prisma.subscription.create({
    data: {
      companyId: data.companyId,
      planId: data.planId,
      status: data.status,
      startDate: data.startDate,
      endDate: data.endDate,
    },
    include: {
      plan: true,
      company: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });
};

export const findCompanySubscription = async (companyId: string) => {
  const now = new Date();
  return prisma.subscription.findFirst({
    where: {
      companyId,
      status: {
        in: ["TRIAL", "ACTIVE"],
      },
      startDate: {
        lte: now,
      },
      OR: [
        { endDate: null },
        { endDate: { gt: now } },
      ],
    },
    include: {
      plan: true,
      company: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: {
      startDate: "desc",
    },
  });
};

export const findSubscriptionById = async (
  subscriptionId: string
) => {
  return prisma.subscription.findUnique({
    where: {
      id: subscriptionId,
    },
    include: {
      plan: true,
      company: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });
};

export const findPlanByIdForSubscription = async (
  planId: string
) => {
  return prisma.plan.findUnique({
    where: {
      id: planId,
      isActive: true,
    },
  });
};

export const findCompanySubscriptions = async (
  companyId: string
) => {
  return prisma.subscription.findMany({
    where: {
      companyId,
    },
    include: {
      plan: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const updateSubscriptionPlan = async (
  subscriptionId: string,
  data: {
    planId: string;
    startDate: Date;
    endDate: Date;
    status: "ACTIVE";
  }
) => {
  return prisma.subscription.update({
    where: {
      id: subscriptionId,
    },
    data,
    include: {
      plan: true,
    },
  });
};

export const cancelSubscription = async (subscriptionId: string) => {
  return prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!subscription) {
      throw new Error("Subscription not found");
    }
    if (!["ACTIVE", "TRIAL"].includes(subscription.status)) {
      throw new Error("Subscription is not active");
    }
    if (!subscription.endDate) {
      throw new Error("Subscription expiry date is missing");
    }
    if (subscription.endDate <= new Date()) {
      throw new Error("Subscription has already expired");
    }
    return tx.subscription.update({
      where: { id: subscriptionId },
      data: {
        cancelAtPeriodEnd: true,
      },
      include: { plan: true },
    });
  });
};

export const countCompanyUsers = async (
  companyId: string
) => {
  return prisma.user.count({
    where: {
      companyId,
      deletedAt: null,
    },
  });
};

export const expireCompanySubscriptions = async () => {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const cancelled = await tx.subscription.updateMany({
      where: {
        status: { in: ["TRIAL", "ACTIVE"] },
        cancelAtPeriodEnd: true,
        endDate: { not: null, lte: now },
      },
      data: {
        status: "CANCELLED",
      },
    });
    const expired = await tx.subscription.updateMany({
      where: {
        status: { in: ["TRIAL", "ACTIVE"] },
        cancelAtPeriodEnd: false,
        endDate: { not: null, lte: now },
      },
      data: {
        status: "EXPIRED",
      },
    });
    return {
      cancelled: cancelled.count,
      expired: expired.count,
    };
  });
};

export const createPaidSubscription = async (data: {
  companyId: string;
  planId: string;
  startDate: Date;
  endDate: Date;
}) => {
  return prisma.subscription.create({
    data: {
      companyId: data.companyId,
      planId: data.planId,
      status: "ACTIVE",
      startDate: data.startDate,
      endDate: data.endDate,
    },
  });
};

export const findCompanySubscriptionById = async (
  subscriptionId: string,
  companyId: string
) =>
  prisma.subscription.findFirst({
    where: {
      id: subscriptionId,
      companyId,
      status: { in: ["TRIAL", "ACTIVE"] },
    },
    include: {
      plan: true,
      company: { select: { id: true, name: true, email: true } },
    },
  });
