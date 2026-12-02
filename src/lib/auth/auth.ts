import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { env } from "@/config/env";
import { LoginSchema } from "@/types/api";
import {
  extractClientIpFromHeaders,
  checkLoginRateLimit,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts,
} from "@/lib/rate-limit";

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  secret: env.NEXTAUTH_SECRET,
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Salon Credentials",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "salon@tukasa.com" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        await connectToDatabase();

        const clientIp = extractClientIpFromHeaders(req?.headers);
        const rawEmail =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : undefined;

        const throttle = await checkLoginRateLimit(clientIp, rawEmail);
        if (!throttle.allowed) {
          throw new Error(
            "Too many failed login attempts. Please wait a few minutes and try again."
          );
        }

        const parsed = LoginSchema.safeParse(credentials);
        if (!parsed.success) {
          await recordFailedLoginAttempt(clientIp, rawEmail);
          throw new Error("Invalid email or password format");
        }

        const normalizedEmail = parsed.data.email.trim().toLowerCase();
        const user = await User.findOne({
          email: normalizedEmail,
        }).select("+passwordHash");

        if (!user) {
          // Constant time comparison to prevent timing / email enumeration attacks
          await bcrypt.compare(
            parsed.data.password,
            "$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ12345"
          );
          await recordFailedLoginAttempt(clientIp, normalizedEmail);
          throw new Error("Invalid credentials");
        }

        const isPasswordMatch = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash
        );

        if (!isPasswordMatch) {
          await recordFailedLoginAttempt(clientIp, normalizedEmail);
          throw new Error("Invalid credentials");
        }

        if (user.status !== "ACTIVE") {
          await recordFailedLoginAttempt(clientIp, normalizedEmail);
          throw new Error("Account has been deactivated. Please contact the salon owner.");
        }

        await clearFailedLoginAttempts(clientIp, normalizedEmail);

        // Update last login timestamp asynchronously
        User.updateOne({ _id: user._id }, { lastLoginAt: new Date() }).exec();

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.status = user.status;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token) {
        session.user.id = token.id as string;
        session.user.role = token.role as any;
        session.user.status = token.status as any;
      }
      return session;
    },
  },
};

