"use client";

import { useState } from "react";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await authClient.signOut();
        // Full navigation: no page of the signed-in session stays in memory.
        window.location.assign("/entrar");
      }}
    >
      Cerrar sesión
    </Button>
  );
}
