import { z } from "zod";

export const createUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name must not exceed 100 characters"),
    email: z
      .string()
      .trim()
      .email("Please enter a valid email address")
      .toLowerCase()
      .max(254, "Email must not exceed 254 characters"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(100, "Password must not exceed 100 characters"),
    role: z.enum(["ADMIN", "USER"]),
  })
  .strict();

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(100, "Name must not exceed 100 characters")
      .optional(),
    email: z
      .string()
      .trim()
      .email("Please enter a valid email address")
      .toLowerCase()
      .max(254, "Email must not exceed 254 characters")
      .optional(),
    role: z.enum(["ADMIN", "USER"]).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.email !== undefined ||
      data.role !== undefined,
    {
      message: "At least one field is required to update a user",
    }
  );

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const updateUserStatusSchema = z
  .object({
    status: z.enum(["ACTIVE", "INACTIVE"]),
  })
  .strict();

export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;