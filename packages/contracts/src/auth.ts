import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(120)
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(128)
});
export type LoginInput = z.infer<typeof loginSchema>;

export type UserRole = "customer" | "staff" | "owner";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
};

export type AuthResponse = {
  accessToken: string;
  user: AuthUser;
};

export const addressSchema = z.object({
  recipient: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(32),
  line1: z.string().trim().min(1).max(240),
  ward: z.string().trim().min(1).max(120),
  district: z.string().trim().min(1).max(120),
  province: z.string().trim().min(1).max(120),
  note: z.string().trim().max(240).optional(),
  isDefault: z.boolean().optional()
});
export type AddressInput = z.infer<typeof addressSchema>;

export const addressPatchSchema = addressSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one address field is required"
});
export type AddressPatchInput = z.infer<typeof addressPatchSchema>;

export type AddressResponse = AddressInput & {
  id: string;
};
