import { getRequestConfig } from "next-intl/server";
import messages from "../../messages/es.json";

/**
 * Spanish only for now (ADR-016): no locale in the URL and no language
 * switcher. English arrives with the visual finish (M6).
 */
export default getRequestConfig(async () => ({
  locale: "es",
  messages,
  timeZone: "Europe/Madrid",
}));
