import type messages from "../../messages/es.json";

// Every t("Namespace.key") call is checked against messages/es.json.
declare module "next-intl" {
  interface AppConfig {
    Locale: "es";
    Messages: typeof messages;
  }
}
