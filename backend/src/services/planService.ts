import {createPlan, findActivePlanById, findAllPlans, findPlanById, findPlanByName, findPlanUsageCounts, updatePlan, updatePlanStatus} from "../repositories/planRepository.js";
import type {CreatePlanInput, UpdatePlanInput} from "../validators/planValidator.js";

export const createNewPlan = async (data: CreatePlanInput) => {
  const existingPlan = await findPlanByName(data.name);
  if (existingPlan) {
    throw new Error("A plan with this name already exists");
  }
  return createPlan(data);
};

export const getAllPlans = async (includeInactive = false) => {
  return findAllPlans(includeInactive);
};

export const getPlan = async (planId: string) => {
  const plan = await findActivePlanById(planId);
  if (!plan) {
    throw new Error("Active plan not found");
  }
  return plan;
};

export const editPlan = async (planId: string, data: UpdatePlanInput) => {
  const existingPlan = await findPlanById(planId);
  if (!existingPlan) {
    throw new Error("Plan not found");
  }
  if (data.name && data.name !== existingPlan.name) {
    const planWithSameName = await findPlanByName(data.name);
    if (planWithSameName) {
      throw new Error("A plan with this name already exists");
    }
  }
  const usage = await findPlanUsageCounts(planId);
  if (usage.hasUsage) {
    const currentValues = {
      name: existingPlan.name,
      price: Number(existingPlan.price),
      durationDays: existingPlan.durationDays,
      maxUsers: existingPlan.maxUsers,
      maxProjects: existingPlan.maxProjects,
    };
    const protectedFields = ["name", "price", "durationDays", "maxUsers", "maxProjects"] as const;
    const hasProtectedChanges = protectedFields.some((field) => {
      const newValue = data[field];
      return (newValue !== undefined && newValue !== currentValues[field]);
    });
    if (hasProtectedChanges) {
      throw new Error("This plan has existing subscriptions or payments. Its name, price, duration, user limit and project limit cannot be changed. Please create a new plan instead."
      );
    }
  }
  return updatePlan(planId, data);
};

export const changePlanStatus = async (planId: string, isActive: boolean) => {
  const existingPlan = await findPlanById(planId);
  if (!existingPlan) {
    throw new Error("Plan not found");
  }
  return updatePlanStatus(planId, isActive);
};

export const getPlanForSuperadmin = async (planId: string) => {
  const plan = await findPlanById(planId);
  if (!plan) {
    throw new Error("Plan not found");
  }
  return plan;
};