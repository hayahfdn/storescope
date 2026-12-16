import { Logo } from "@/components/Logo";
import { loginAction } from "@/lib/actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const q = await searchParams;
  const next = typeof q.next === "string" ? q.next : "/";
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink p-6">
      <form action={loginAction} className="w-full max-w-sm space-y-4 rounded-2xl bg-card p-6">
        <div className="rounded-xl bg-ink p-3 text-white"><Logo /></div>
        <input type="hidden" name="next" value={next.startsWith("/") ? next : "/"} />
        <label className="block"><span className="label">Password</span><input type="password" name="password" required autoFocus className="input" /></label>
        {q.error && <p className="text-sm text-signal">Wrong password.</p>}
        <button className="btn-primary w-full">Sign in</button>
      </form>
    </div>
  );
}
