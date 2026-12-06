import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {getCompanySubscription, getCompanySubscriptionHistory, cancelCompanySubscription, createCompanySubscription} from "../services/subscriptionService.js";
import {createSubscriptionSchema, changeSubscriptionPlanSchema} from "../validators/subscriptionValidator.js";
import {createCheckoutSession, createPlanChangeCheckoutSession} from "../services/paymentService.js";
import { findActivePlanById } from "../repositories/planRepository.js";

export const createSubscriptionController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      res.status(403).json({
        success: false,
        message: "Company is required",
      });
      return;
    }
    const result = createSubscriptionSchema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.flatten().fieldErrors,
      });
      return;
    }
    const plan = await findActivePlanById(result.data.planId);
    if (!plan) {
      res.status(404).json({
        success: false,
        message: "Plan not found or inactive",
      });
      return;
    }
    if (Number(plan.price) === 0) {
      const subscription = await createCompanySubscription(companyId, plan.id);
      res.status(201).json({
        success: true,
        message: "Free trial activated successfully",
        data: {
          type: "FREE",
          subscription,
        },
      });
      return;
    }
    const checkout = await createCheckoutSession(companyId, plan.id);
    res.status(201).json({
      success: true,
      message: "Stripe Checkout session created successfully",
      data: {
        type: "PAID",
        ...checkout,
      },
    });
  } catch (error) {
    console.error("Create subscription failed:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create subscription",
    });
  }
};

export const getCompanySubscriptionController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(403).json({
      success: false,
      message: "Company is required",
    });
    return;
  }
  try {
    const subscription = await getCompanySubscription(companyId);
    res.status(200).json({
      success: true,
      data: subscription,
    });
  } catch (error) {
    console.error("Get company subscription failed:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get company subscription",
    });
  }
};

export const getSubscriptionHistoryController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(403).json({
      success: false,
      message: "Company is required",
    });
    return;
  }
  try {
    const subscriptions = await getCompanySubscriptionHistory(companyId);
    res.status(200).json({
      success: true,
      data: subscriptions,
    });
  } catch (error) {
    console.error("Get subscription history failed:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get subscription history",
    });
  }
};

export const changeSubscriptionPlanController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(403).json({
      success: false,
      message: "Company context is required",
    });
    return;
  }
  const result = changeSubscriptionPlanSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({
      success: false,
      message: "Invalid subscription plan data",
      errors: result.error.flatten().fieldErrors,
    });
    return;
  }
  try {
    const checkout = await createPlanChangeCheckoutSession(companyId, result.data.planId);
    res.status(201).json({
      success: true,
      message: "Plan-change checkout created successfully",
      data: {
        type: "PLAN_CHANGE",
        paymentId: checkout.paymentId,
        sessionId: checkout.sessionId,
        checkoutUrl: checkout.checkoutUrl,
      },
    });
  } catch (error) {
    console.error("Change subscription plan failed:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to create plan-change checkout",
    });
  }
};

export const cancelSubscriptionController = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const companyId = req.user?.companyId;
  if (!companyId) {
    res.status(403).json({
      success: false,
      message: "Company is required",
    });
    return;
  }
  try {
    const subscription = await cancelCompanySubscription(companyId);
    res.status(200).json({
      success: true,
      message: "Subscription cancellation scheduled successfully",
      data: subscription,
    });
  } catch (error) {
    console.error("Cancel subscription failed:", error);
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to cancel subscription",
    });
  }
};
