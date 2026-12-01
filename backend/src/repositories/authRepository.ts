import { prisma } from "../config/database.js";
import { generateNameShortCode } from "../utils/nameCode.js";

export const findUserByEmail = async (email: string) =>
  prisma.user.findFirst({
    where: {
      email,
      deletedAt: null,
    },
  });

export const createCompany = async (name: string, email: string) => {
  const baseCode = generateNameShortCode(name);
  for (let attempt = 0; attempt < 100; attempt++) {
    const companyCode =
      attempt === 0 ? baseCode : `${baseCode}${attempt + 1}`;
    try {
      return await prisma.company.create({
        data: {
          name,
          email,
          companyCode,
        },
      });
    } catch (error) {
      const isUniqueConflict = typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
      if (!isUniqueConflict) {
        throw error;
      }
      const existingCode = await prisma.company.findUnique({
        where: { companyCode },
        select: { id: true },
      });
      if (!existingCode) {
        throw error;
      }
    }
  }
  throw new Error("Unable to generate a unique company code");
};

export const createUser = async (data: {
    name: string,
    email: string,
    password: string,
    companyId: string
}) => {
    return prisma.user.create({
        data: {
            name: data.name,
            email: data.email,
            password: data.password,
            companyId: data.companyId,
            role: "ADMIN",
        },
    });
};

export const createRegistration = async (data: {
  name: string;
  email: string;
  password: string;
  companyName: string;
  verificationToken: string;
  verificationTokenExpiresAt: Date;
}) => {
  const baseCode = generateNameShortCode(data.companyName);
  for(let attempt = 0; attempt < 100; attempt++) {
    const companyCode = attempt === 0 ? baseCode : `${baseCode}${attempt + 1}`;
    try {
      return await prisma.$transaction(async (tx) => {
        const company = await tx.company.create({
          data: {
            name: data.companyName,
            email: data.email,
            companyCode,
          },
        });
        const user = await tx.user.create({
          data: {
            name: data.name,
            email: data.email,
            password: data.password,
            companyId: company.id,
            role: "ADMIN"
          },
        });
        await tx.emailVerificationToken.create({
          data: {
            userId: user.id,
            token: data.verificationToken,
            expiresAt: data.verificationTokenExpiresAt
          },
        });
        return {company, user};
      });
    } catch (error) {
      const isUniqueConflict = typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
      if(!isUniqueConflict) {
        throw error;
      }
      const existingCode = await prisma.company.findUnique({
        where: {companyCode},
        select: {id: true}
      });
      if(!existingCode) {
        throw error;
      }
    }
  }
  throw new Error("Unable to generate a unique company code");
};

export const createEmailVerificationToken = async (userId: string, token: string, expiresAt: Date) => {
    return prisma.emailVerificationToken.create({
        data: {
            userId,
            token,
            expiresAt,
        },
    });
};

export const createRefreshToken = async (userId: string, token: string, expiresAt: Date) => {
  return prisma.refreshToken.create({
    data: {
      userId,
      token,
      expiresAt,
    },
  });
};

export const findRefreshToken = async (token: string) =>
  prisma.refreshToken.findUnique({
    where: { token },
    include: {
      user: {
        include: {
          company: {
            select: {
              isSuspended: true,
            },
          },
        },
      },
    },
  });

export const revokeRefreshToken = async (token: string) => {
  return prisma.refreshToken.update({
    where: {
      token,
    },
    data: {
      revokedAt: new Date(),
    },
  });
};

export const createPasswordResetToken = async (userId: string, token: string, expiresAt: Date) => {
  return prisma.passwordResetToken.create({
    data: {
      userId,
      token,
      expiresAt,
    },
  });
};

export const findPasswordResetToken = async (token: string) => {
  return prisma.passwordResetToken.findUnique({
    where: {
      token,
    },
    include: {
      user: true,
    },
  });
};

export const markPasswordResetTokenAsUsed = async (tokenId: string) => {
  return prisma.passwordResetToken.update({
    where: {
      id: tokenId,
    },
    data: {
      usedAt: new Date(),
    },
  });
};

export const updateUserPassword = async (userId: string, password: string) => {
  return prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      password,
    },
  });
};

export const createLoginOtp = async (userId: string, otpHash: string, expiresAt: Date) => {
  return prisma.loginOtp.create({
    data: {
      userId,
      otpHash,
      expiresAt,
    },
  });
};

export const findLatestLoginOtp = async (userId: string) => {
  return prisma.loginOtp.findFirst({
    where: {
      userId,
      verifiedAt: null,
      invalidatedAt: null,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const markLoginOtpAsVerified = async (otpId: string) => {
  return prisma.loginOtp.update({
    where: {
      id: otpId,
    },
    data: {
      verifiedAt: new Date(),
    },
  });
};

export const incrementLoginOtpAttempts = async (otpId: string) => {
  return prisma.loginOtp.update({
    where: {
      id: otpId,
    },
    data: {
      attempts: {
        increment: 1,
      },
    },
  });
};

export const invalidateLoginOtp = async (otpId: string) => {
  return prisma.loginOtp.update({
    where: {
      id: otpId,
    },
    data: {
      invalidatedAt: new Date(),
    },
  });
};

export const findLatestEmailVerificationToken = async (userId: string) => {
  return prisma.emailVerificationToken.findFirst({
    where: {
      userId,
      usedAt: null,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};