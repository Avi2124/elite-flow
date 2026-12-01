import { Router } from "express";
import {checkRenewalEligibility, createRenewalCheckout} from "../controllers/renewalController.js";
import { authenticate } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";

const renewalRoutes = Router();

renewalRoutes.get("/:subscriptionId/eligibility", authenticate, authorize("ADMIN", "USER"), checkRenewalEligibility);
renewalRoutes.post("/:subscriptionId/checkout", authenticate, authorize("ADMIN"), createRenewalCheckout);

export default renewalRoutes;