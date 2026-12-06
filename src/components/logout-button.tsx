import { LogOut } from "lucide-react"
import { logout } from "@/actions/auth"
import { Button } from "@/components/ui/button"

export function LogoutButton({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <form action={logout} className={className}>
      <Button type="submit" variant="outline" size={iconOnly ? "icon-lg" : "lg"} aria-label="Log out">
        <LogOut />
        {!iconOnly && "Log out"}
      </Button>
    </form>
  )
}
