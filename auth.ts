import NextAuth from "next-auth"
import Credentials from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import { getUserByEmail, touchLastLogin } from "@/lib/users"
import { ensureDb } from "@/lib/db"

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null

        await ensureDb()
        const user = await getUserByEmail(credentials.email as string)
        if (!user) return null

        const valid = await bcrypt.compare(credentials.password as string, user.password_hash)
        if (!valid) return null

        // Fire-and-forget; last_login is informational and should not block sign-in
        touchLastLogin(user.id).catch(() => {})

        return { id: user.id, email: user.email, name: user.name }
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) token.id = user.id
      return token
    },
    session({ session, token }) {
      return {
        ...session,
        user: {
          ...session.user,
          id: (token.id ?? token.sub) as string,
        },
      }
    },
  },
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
})
