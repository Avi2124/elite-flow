import type {Request, Response} from "express";
import {createSuperadmin, getAllCompanies, getCompanyDetails} from "../services/superadminService.js";
import {createSuperadminSchema} from "../validators/superadminValidator.js";
import type {AuthenticatedRequest} from "../middleware/authMiddleware.js";
import {suspendCompany, reactivateCompany} from "../services/superadminService.js";

export const setupSuperadmin = async (req: Request, res: Response) => {
  try {
    const setupSecret = process.env.SUPERADMIN_SETUP_SECRET;
    if (!setupSecret) {
      return res.status(500).json({
        success: false,
        message: "Superadmin setup is not configured",
      });
    }
    const providedSecret = req.headers["x-superadmin-setup-secret"];
    if (typeof providedSecret !== "string" || providedSecret !== setupSecret) {
      return res.status(403).json({
        success: false,
        message: "Invalid superadmin setup secret",
      });
    }
    const data = createSuperadminSchema.parse(req.body);
    const user = await createSuperadmin(data);
    return res.status(201).json({
      success: true,
      message: "Superadmin created successfully",
      data: user,
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  }
};

export const getAllCompaniesController = async (req: Request, res: Response) => {
  try {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 10);
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
      });
    }
    const result = await getAllCompanies({page, limit, search});
    return res.status(200).json({
      success: true,
      message: "Companies retrieved successfully",
      data: result,
    });
  } catch (error) {
    console.error("Get all companies error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve companies",
    });
  }
};

export const getCompanyDetailsController = async (req: Request, res: Response) => {
  try {
    const {companyId} = req.params;
    if (typeof companyId !== "string" || !companyId) {
      return res.status(400).json({
        success: false,
        message: "Company ID is required",
      });
    }
    const company = await getCompanyDetails(companyId);
    return res.status(200).json({
      success: true,
      message: "Company details retrieved successfully",
      data: company,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Company not found") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }
    console.error("Get company details error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve company details",
    });
  }
};

export const suspendCompanyController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }
    const { companyId } = req.params;
    if (typeof companyId !== "string" || !companyId) {
      return res.status(400).json({
        success: false,
        message: "Company ID is required",
      });
    }
    const result = await suspendCompany(companyId, req.user.userId);
    return res.status(200).json({
      success: true,
      message: "Company suspended successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Company not found") {
        return res.status(404).json({
          success: false,
          message: error.message,
        });
      }
      if (error.message === "Company is already suspended") {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }
    }
    console.error("Suspend company error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to suspend company",
    });
  }
};

export const reactivateCompanyController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }
    const { companyId } = req.params;
    if (typeof companyId !== "string" || !companyId) {
      return res.status(400).json({
        success: false,
        message: "Company ID is required",
      });
    }
    const result = await reactivateCompany(companyId, req.user.userId);
    return res.status(200).json({
      success: true,
      message: "Company reactivated successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Company not found") {
        return res.status(404).json({
          success: false,
          message: error.message,
        });
      }
      if (error.message === "Company is not suspended") {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }
    }
    console.error("Reactivate company error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to reactivate company",
    });
  }
};