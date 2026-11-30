"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";

export function SignOutButton() {
  const t = useTranslations("SignOut");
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
      {t("button")}
    </Button>
  );
}
