import type {Response, NextFunction} from "express";
import type {AuthenticatedRequest} from "../middleware/authMiddleware.js";
import {createCheckoutSession} from "../services/paymentService.js";
import {createCheckoutSchema} from "../validators/paymentValidator.js";

export const createCheckoutController = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const validation = createCheckoutSchema.safeDecode(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        message: "Invalid request data",
        errors: validation.error.flatten(),
      });
      return;
    }
    const companyId = req.user?.companyId;
    if (!companyId) {
      res.status(403).json({
        success: false,
        message: "A company account is required",
      });
      return;
    }
    const result = await createCheckoutSession(companyId, validation.data.planId);
    res.status(201).json({
      success: true,
      message: "Checkout session created successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};