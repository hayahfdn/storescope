// Single-user password protection. The cookie holds a hash of APP_PASSWORD, so changing the password logs everyone out.
export async function sessionToken(): Promise<string> {
  const data = new TextEncoder().encode(`storescope:${process.env.APP_PASSWORD ?? ""}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
