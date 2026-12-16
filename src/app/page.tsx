import { AuthShell } from "@/components/AuthShell";
import { getServerSessionUser } from "@/lib/authSession";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialUser = getServerSessionUser();
  return <AuthShell initialUser={initialUser} />;
}
