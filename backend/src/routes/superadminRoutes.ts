import {Router} from "express";
import {setupSuperadmin, getAllCompaniesController, getCompanyDetailsController, suspendCompanyController, reactivateCompanyController} from "../controllers/superadminController.js";
import {recoverPayment} from "../controllers/paymentRecoveryController.js";
import {authenticate} from "../middleware/authMiddleware.js";
import {authorize} from "../middleware/roleMiddleware.js";
import { getAllPlansForSuperadminController, getPlanForSuperadminController } from "../controllers/planController.js";

const superadminRoutes = Router();

superadminRoutes.post("/setup", setupSuperadmin);
superadminRoutes.use(authenticate, authorize("SUPERADMIN"));
superadminRoutes.get("/companies", getAllCompaniesController);
superadminRoutes.get("/plans", getAllPlansForSuperadminController);
superadminRoutes.get("/plans/:planId", getPlanForSuperadminController);
superadminRoutes.get("/companies/:companyId", getCompanyDetailsController);
superadminRoutes.post("/payments/:paymentId/recover", recoverPayment);
superadminRoutes.post("/companies/:companyId/suspend", suspendCompanyController);
superadminRoutes.patch("/companies/:companyId/reactivate", reactivateCompanyController);

export default superadminRoutes;