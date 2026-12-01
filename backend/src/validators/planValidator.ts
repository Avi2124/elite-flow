import { z } from "zod";

export const createPlanSchema = z.object({
  name: z.string().trim().min(2, "Plan name must be at least 2 characters").max(100, "Plan name must not exceed 100 characters"),
  description: z.string().trim().max(500, "Description must not exceed 500 characters").optional(),
  price: z.number().finite("Price must be a valid number").min(0, "Price cannot be negative").refine((value) => Number.isInteger(value * 100), "Price can have at most 2 decimal places"),
  durationDays: z.number().int("Duration must be a whole number").positive("Duration must be greater than 0"),
  maxUsers: z.number().int("Maximum users must be a whole number").positive("Maximum users must be greater than 0"),
  maxProjects: z.number().int("Maximum projects must be a whole number").positive("Maximum projects must be greater than 0"),
});

export const updatePlanSchema = createPlanSchema.partial().refine(
    (data) => Object.keys(data).length > 0,
    {message: "At least one field is required to update a plan"}
  );

export const updatePlanStatusSchema = z.object({
  isActive: z.boolean({
    error: "isActive must be a boolean",
  }),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type UpdatePlanStatusInput = z.infer<typeof updatePlanStatusSchema>;