import {createSuperadmin as createSuperadminRepository} from "../repositories/userRepository.js";
import {findUserByEmail} from "../repositories/authRepository.js";
import {findCompanies, findCompanyDetails} from "../repositories/companyRepository.js";
import {hashPassword} from "../utils/password.js";
import type {CreateSuperadminInput} from "../validators/superadminValidator.js";
import {suspendCompany as suspendCompanyRepository, reactivateCompany as reactivateCompanyRepository} from "../repositories/companyRepository.js";

export const createSuperadmin = async (data: CreateSuperadminInput) => {
  const existingUser = await findUserByEmail(data.email);
  if (existingUser) {
    throw new Error("Email is already registered");
  }
  const hashedPassword = await hashPassword(data.password);
  const user = await createSuperadminRepository({
    name: data.name,
    email: data.email,
    password: hashedPassword,
  });
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    companyId: user.companyId,
    status: user.status,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
  };
};

export const getAllCompanies = async (params: {
  page?: number;
  limit?: number;
  search?: string;
}) => {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 10));
  const { companies, total } = await findCompanies({
    search: params.search?.trim(),
    skip: (page - 1) * limit,
    take: limit,
  });
  return {
    companies: companies.map((company) => ({
      id: company.id,
      companyCode: company.companyCode,
      name: company.name,
      email: company.email,
      phone: company.phone,
      isActive: company.isActive,
      isSuspended: company.isSuspended,
      createdAt: company.createdAt,
      totalUsers: company._count.users,
      totalProjects: company._count.projects,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getCompanyDetails = async (companyId: string) => {
  const company = await findCompanyDetails(companyId);
  if (!company) {
    throw new Error("Company not found");
  }
  return {
    id: company.id,
    companyCode: company.companyCode,
    name: company.name,
    email: company.email,
    phone: company.phone,
    address: company.address,
    isActive: company.isActive,
    isSuspended: company.isSuspended,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt,
    counts: {
      users: company._count.users,
      projects: company._count.projects,
      subscriptions: company._count.subscriptions,
      payments: company._count.payments,
    },
  };
};

export const suspendCompany = async (companyId: string, actorId: string) => {
  const result = await suspendCompanyRepository(companyId, actorId);
  return {
    companyId: result.company.id,
    companyCode: result.company.companyCode,
    name: result.company.name,
    isSuspended: result.company.isSuspended,
    deactivatedUsers: result.deactivatedUsers,
    revokedRefreshTokens: result.revokedRefreshTokens,
  };
};

export const reactivateCompany = async (companyId: string, actorId: string) => {
  const result = await reactivateCompanyRepository(companyId, actorId);
  return {
    companyId: result.company.id,
    companyCode: result.company.companyCode,
    name: result.company.name,
    isSuspended: result.company.isSuspended,
    reactivatedUsers: result.reactivatedUsers,
  };
};