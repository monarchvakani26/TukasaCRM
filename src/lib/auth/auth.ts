import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { env } from "@/config/env";
import { LoginSchema } from "@/types/api";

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
      async authorize(credentials) {
        const parsed = LoginSchema.safeParse(credentials);
        if (!parsed.success) {
          throw new Error("Invalid email or password format");
        }

        await connectToDatabase();

        const user = await User.findOne({
          email: parsed.data.email.toLowerCase(),
        }).select("+passwordHash");

        if (!user) {
          // Constant time comparison to prevent timing attacks
          await bcrypt.compare(
            parsed.data.password,
            "$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ12345"
          );
          throw new Error("Invalid credentials");
        }

        if (user.status !== "ACTIVE") {
          throw new Error("Account has been deactivated. Please contact the salon owner.");
        }

        const isPasswordMatch = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash
        );

        if (!isPasswordMatch) {
          throw new Error("Invalid credentials");
        }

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

