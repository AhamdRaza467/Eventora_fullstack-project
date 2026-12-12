import { z } from 'zod';

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

const emailField = z
  .string()
  .trim()
  .min(1, 'Email address is required.')
  .max(255, 'Email address must be at most 255 characters.')
  .pipe(z.email('Enter a valid email address.'));

const passwordPolicyField = z
  .string()
  .refine((val) => utf8ByteLength(val) >= 8, {
    message: 'Password must be at least 8 UTF-8 bytes.',
  })
  .refine((val) => utf8ByteLength(val) <= 72, {
    message: 'Password must be at most 72 UTF-8 bytes.',
  });

const otpField = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit numeric verification code.');

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(100, 'Full name must be at most 100 characters.'),
    email: emailField,
    rollNumber: z
      .string()
      .trim()
      .max(30, 'Roll number must be at most 30 characters.')
      .optional()
      .or(z.literal('')),
    password: passwordPolicyField,
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match. Re-enter to continue.',
  });

export type RegisterFormValues = z.infer<typeof registerSchema>;

export const verifyEmailSchema = z.object({
  email: emailField,
  otp: otpField,
});

export type VerifyEmailFormValues = z.infer<typeof verifyEmailSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(256, 'Password is too long.'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: emailField,
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    email: emailField,
    otp: otpField,
    newPassword: passwordPolicyField,
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match. Re-enter to continue.',
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
