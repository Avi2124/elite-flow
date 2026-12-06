import { prisma } from "../config/database.js";
import { generateNameShortCode } from "../utils/nameCode.js";

export type ProjectStatus = "PLANNING" | "ACTIVE" | "COMPLETED" | "ON_HOLD" | "CANCELLED";
export type ProjectSortField = "createdAt" | "updatedAt" | "name" | "startDate" | "endDate";
export type SortOrder = "asc" | "desc";

export interface ProjectListFilters {
  page: number;
  limit: number;
  search?: string;
  status?: ProjectStatus;
  sortBy: ProjectSortField;
  sortOrder: SortOrder;
}

export const findProjectsByCompany = async (companyId: string, filters: ProjectListFilters) => {
  const {page, limit, search, status, sortBy, sortOrder} = filters;
  const where = {
    companyId,
    ...(status ? { status } : {}),
    ...(search
      ? {
          name: {
            contains: search,
            mode: "insensitive" as const,
          },
        }
      : {}),
  };
  const [projects, total] = await prisma.$transaction([
    prisma.project.findMany({
      where,
      orderBy: {[sortBy]: sortOrder},
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.project.count({
      where,
    }),
  ]);
  return {
    projects,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const findProjectByIdAndCompany = async (projectId: string, companyId: string) => {
  return prisma.project.findFirst({
    where: {
      id: projectId,
      companyId,
    },
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
            },
          },
        },
      },
    },
  });
};

export const createProject = async (data: {
  companyId: string;
  name: string;
  description?: string;
  startDate?: Date;
  endDate?: Date;
}) => {
  const baseCode = generateNameShortCode(data.name);
  for (let attempt = 0; attempt < 100; attempt++) {
    const projectCode = attempt === 0 ? baseCode : `${baseCode}${attempt + 1}`;
    try {
      return await prisma.project.create({
        data: {
          companyId: data.companyId,
          name: data.name,
          description: data.description,
          startDate: data.startDate,
          endDate: data.endDate,
          projectCode,
          taskCodePrefix: projectCode,
        },
      });
    } catch (error) {
      const isUniqueConflict = typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
      if (!isUniqueConflict) {
        throw error;
      }
      const existingProject = await prisma.project.findFirst({
        where: {
          companyId: data.companyId,
          projectCode,
        },
        select: { id: true },
      });
      if (!existingProject) {
        throw error;
      }
    }
  }
  throw new Error("Unable to generate a unique project code");
};

export const updateProject = async (
  projectId: string,
  data: {
    name?: string;
    description?: string;
    startDate?: Date;
    endDate?: Date;
  }
) => {
  return prisma.project.update({
    where: {
      id: projectId,
    },
    data,
  });
};

export const updateProjectStatus = async (
  projectId: string,
  status: "PLANNING" | "ACTIVE" | "COMPLETED" | "ON_HOLD" | "CANCELLED") => {
  return prisma.project.update({
    where: {
      id: projectId,
    },
    data: {
      status,
    },
  });
};

export const deleteProject = async (projectId: string) => {
  return prisma.project.delete({
    where: {
      id: projectId,
    },
  });
};

export const findProjectMember = async (projectId: string, userId: string) => {
  return prisma.projectMember.findUnique({
    where: {
      projectId_userId: {
        projectId,
        userId,
      },
    },
  });
};

export const findProjectMembers = async (projectId: string) => {
  return prisma.projectMember.findMany({
    where: {
      projectId,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
};

export const addProjectMember = async (projectId: string, userId: string) => {
  return prisma.projectMember.create({
    data: {
      projectId,
      userId,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
        },
      },
    },
  });
};

export const removeProjectMember = async (projectId: string, userId: string) => {
  return prisma.projectMember.delete({
    where: {
      projectId_userId: {
        projectId,
        userId,
      },
    },
  });
};

export const countCompanyProjects = async (companyId: string) => {
  return prisma.project.count({
    where: {
      companyId,
    },
  });
};