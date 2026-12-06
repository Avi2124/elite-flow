import { prisma } from "../config/database.js";

export const findCompanyById = async (companyId: string) => {
  return prisma.company.findUnique({
    where: { id: companyId },
  });
};

export const findCompanyByEmail = async (email: string) => {
  return prisma.company.findUnique({
    where: { email },
  });
};

export const updateCompany = async (
  companyId: string,
  data: {
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
  }
) => {
  return prisma.company.update({
    where: { id: companyId },
    data,
  });
};

export const findCompanies = async (params: {
  search?: string;
  skip: number;
  take: number;
}) => {
  const where = params.search
    ? {
        OR: [
          { name: { contains: params.search, mode: "insensitive" as const } },
          { email: { contains: params.search, mode: "insensitive" as const } },
          { companyCode: { contains: params.search, mode: "insensitive" as const } },
        ],
      }
    : {};
  const [companies, total] = await prisma.$transaction([
    prisma.company.findMany({
      where,
      skip: params.skip,
      take: params.take,
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            users: true,
            projects: true,
          },
        },
      },
    }),
    prisma.company.count({ where }),
  ]);
  return { companies, total };
};

export const findCompanyDetails = async (companyId: string) => {
  return prisma.company.findUnique({
    where: { id: companyId },
    include: {
      _count: {
        select: {
          users: true,
          projects: true,
          subscriptions: true,
          payments: true,
        },
      },
    },
  });
};

export const suspendCompany = async (companyId: string, actorId: string) => {
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({
      where: { id: companyId },
    });
    if (!company) {
      throw new Error("Company not found");
    }
    if (company.isSuspended) {
      throw new Error("Company is already suspended");
    }
    const companyUsers = await tx.user.findMany({
      where: { companyId },
      select: { id: true },
    });
    const userIds = companyUsers.map((user) => user.id);
    const revokedTokens = userIds.length ? await tx.refreshToken.updateMany({
          where: {
            userId: { in: userIds },
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
          },
        })
      : { count: 0 };
    const updatedCompany = await tx.company.update({
      where: { id: companyId },
      data: { isSuspended: true },
    });
    const deactivatedUsers = await tx.user.updateMany({
      where: {
        companyId,
        status: "ACTIVE",
        deletedAt: null,
      },
      data: {
        status: "INACTIVE",
        deactivationReason: "COMPANY_SUSPENDED",
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        companyId,
        action: "COMPANY_SUSPENDED",
        entity: "Company",
        entityId: companyId,
        details: {
          companyName: company.name,
          deactivatedUsers: deactivatedUsers.count,
          revokedRefreshTokens: revokedTokens.count,
        },
      },
    });
    return {
      company: updatedCompany,
      deactivatedUsers: deactivatedUsers.count,
      revokedRefreshTokens: revokedTokens.count,
    };
  });
};

export const reactivateCompany = async (companyId: string, actorId: string) => {
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({
      where: { id: companyId },
    });
    if (!company) {
      throw new Error("Company not found");
    }
    if (!company.isSuspended) {
      throw new Error("Company is not suspended");
    }
    const updatedCompany = await tx.company.update({
      where: { id: companyId },
      data: { isSuspended: false },
    });
    const reactivatedUsers = await tx.user.updateMany({
      where: {
        companyId,
        status: "INACTIVE",
        deactivationReason: "COMPANY_SUSPENDED",
        deletedAt: null,
      },
      data: {
        status: "ACTIVE",
        deactivationReason: null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        companyId,
        action: "COMPANY_REACTIVATED",
        entity: "Company",
        entityId: companyId,
        details: {
          companyName: company.name,
          reactivatedUsers: reactivatedUsers.count,
        },
      },
    });
    return {
      company: updatedCompany,
      reactivatedUsers: reactivatedUsers.count,
    };
  });
};