import { describe, expect, it } from "vitest";
import {
  getSourceConnector,
  isRegisteredConnectorId,
  listSourceConnectors,
  requireSourceConnector,
  SOURCE_CONNECTORS,
  UnknownConnectorError,
} from "./registry.ts";
import { UAM_CONNECTOR_ID, UAM_MIN_INTERVAL_SECONDS } from "./uam.ts";
import { URJC_CONNECTOR_ID, URJC_MIN_INTERVAL_SECONDS } from "./urjc.ts";

describe("typed source connector registry (I1-09)", () => {
  it("registers URJC PDF and UAM SIGMA HTML connectors with their FU-01/FU-02 defaults", () => {
    expect(isRegisteredConnectorId(URJC_CONNECTOR_ID)).toBe(true);
    expect(isRegisteredConnectorId(UAM_CONNECTOR_ID)).toBe(true);
    expect(isRegisteredConnectorId("unknown-connector")).toBe(false);
    expect(isRegisteredConnectorId("toString")).toBe(false);

    const urjc = requireSourceConnector(URJC_CONNECTOR_ID);
    expect(urjc.format).toBe("pdf");
    expect(urjc.defaultMinIntervalSeconds).toBe(URJC_MIN_INTERVAL_SECONDS);
    expect(urjc.extractionProfile.profileId).toBe(URJC_CONNECTOR_ID);
    expect(urjc.normalizer.version).toContain("urjc");

    const uam = requireSourceConnector(UAM_CONNECTOR_ID);
    expect(uam.format).toBe("html");
    expect(uam.defaultMinIntervalSeconds).toBe(UAM_MIN_INTERVAL_SECONDS);
    expect(uam.extractionProfile.profileId).toBe(UAM_CONNECTOR_ID);
    expect(uam.normalizer.version).toContain("uam");

    expect(listSourceConnectors().map((c) => c.id)).toEqual([
      URJC_CONNECTOR_ID,
      UAM_CONNECTOR_ID,
    ]);
    expect(Object.isFrozen(SOURCE_CONNECTORS)).toBe(true);
  });

  it("returns null or throws UnknownConnectorError for unregistered connector ids", () => {
    expect(getSourceConnector("does-not-exist")).toBeNull();
    expect(() => requireSourceConnector("does-not-exist")).toThrow(
      UnknownConnectorError,
    );
  });
});
