import { describe, expect, it } from "vitest";
import {
  AGH_CONNECTOR_ID,
  AGH_MIN_INTERVAL_SECONDS,
  BERGEN_CONNECTOR_ID,
  BERGEN_MIN_INTERVAL_SECONDS,
  BRNO_FIT_CONNECTOR_ID,
  BRNO_FIT_MIN_INTERVAL_SECONDS,
  JONKOPING_CONNECTOR_ID,
  JONKOPING_MIN_INTERVAL_SECONDS,
  LODZ_CONNECTOR_ID,
  LODZ_MIN_INTERVAL_SECONDS,
  PAZMANY_CONNECTOR_ID,
  PAZMANY_MIN_INTERVAL_SECONDS,
  POLIMI_BLOCKED_HOSTS,
  POLIMI_CONNECTOR_ID,
  POLIMI_MIN_INTERVAL_SECONDS,
  TU_DRESDEN_CONNECTOR_ID,
  TU_DRESDEN_MIN_INTERVAL_SECONDS,
} from "./destinations/index.ts";
import {
  UAM_EPS_OFFER_CONNECTOR_ID,
  UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
} from "./offers/index.ts";
import {
  getOfferConnector,
  getSourceConnector,
  isOfferConnectorId,
  isRegisteredConnectorId,
  listSourceConnectors,
  OFFER_CONNECTORS,
  requireSourceConnector,
  SOURCE_CONNECTORS,
  UnknownConnectorError,
} from "./registry.ts";
import { UAM_CONNECTOR_ID, UAM_MIN_INTERVAL_SECONDS } from "./uam.ts";
import { URJC_CONNECTOR_ID, URJC_MIN_INTERVAL_SECONDS } from "./urjc.ts";

describe("typed source connector registry (I1-09 + I1-11 + I3-02)", () => {
  it("registers all 2 origin (FU-01..FU-02), 8 destination (FU-03..FU-10) and 1 offer (FU-11) connectors with their evaluated defaults", () => {
    const expected = [
      {
        id: URJC_CONNECTOR_ID,
        format: "pdf",
        minInterval: URJC_MIN_INTERVAL_SECONDS,
      },
      {
        id: UAM_CONNECTOR_ID,
        format: "html",
        minInterval: UAM_MIN_INTERVAL_SECONDS,
      },
      {
        id: BRNO_FIT_CONNECTOR_ID,
        format: "html",
        minInterval: BRNO_FIT_MIN_INTERVAL_SECONDS,
      },
      {
        id: JONKOPING_CONNECTOR_ID,
        format: "html",
        minInterval: JONKOPING_MIN_INTERVAL_SECONDS,
      },
      {
        id: BERGEN_CONNECTOR_ID,
        format: "html",
        minInterval: BERGEN_MIN_INTERVAL_SECONDS,
      },
      {
        id: PAZMANY_CONNECTOR_ID,
        format: "pdf",
        minInterval: PAZMANY_MIN_INTERVAL_SECONDS,
      },
      {
        id: AGH_CONNECTOR_ID,
        format: "html",
        minInterval: AGH_MIN_INTERVAL_SECONDS,
      },
      {
        id: TU_DRESDEN_CONNECTOR_ID,
        format: "pdf",
        minInterval: TU_DRESDEN_MIN_INTERVAL_SECONDS,
      },
      {
        id: POLIMI_CONNECTOR_ID,
        format: "html",
        minInterval: POLIMI_MIN_INTERVAL_SECONDS,
      },
      {
        id: LODZ_CONNECTOR_ID,
        format: "html",
        minInterval: LODZ_MIN_INTERVAL_SECONDS,
      },
      {
        id: UAM_EPS_OFFER_CONNECTOR_ID,
        format: "xlsx",
        minInterval: UAM_EPS_OFFER_MIN_INTERVAL_SECONDS,
      },
    ] as const;

    for (const item of expected) {
      expect(isRegisteredConnectorId(item.id)).toBe(true);
      const connector = requireSourceConnector(item.id);
      expect(connector.format).toBe(item.format);
      expect(connector.defaultMinIntervalSeconds).toBe(item.minInterval);
      expect(connector.extractionProfile.profileId).toBe(item.id);
      expect(connector.normalizer.version.length).toBeGreaterThan(0);
    }

    expect(isRegisteredConnectorId("unknown-connector")).toBe(false);
    expect(isRegisteredConnectorId("toString")).toBe(false);

    // FU-05 Bergen enforces 10s interval; FU-09 PoliMi enforces www4.ceda.polimi.it block.
    expect(
      requireSourceConnector(BERGEN_CONNECTOR_ID).defaultMinIntervalSeconds,
    ).toBe(10);
    expect(requireSourceConnector(POLIMI_CONNECTOR_ID).blockedHosts).toEqual(
      POLIMI_BLOCKED_HOSTS,
    );

    expect(listSourceConnectors().map((c) => c.id)).toEqual(
      expected.map((item) => item.id),
    );
    expect(Object.isFrozen(SOURCE_CONNECTORS)).toBe(true);
    expect(Object.isFrozen(OFFER_CONNECTORS)).toBe(true);

    // FU-11 offer connector lookup helpers.
    expect(isOfferConnectorId(UAM_EPS_OFFER_CONNECTOR_ID)).toBe(true);
    expect(isOfferConnectorId(UAM_CONNECTOR_ID)).toBe(false);
    expect(getOfferConnector(UAM_EPS_OFFER_CONNECTOR_ID)?.kind).toBe("offer");
    expect(getOfferConnector(UAM_CONNECTOR_ID)).toBeNull();
  });

  it("returns null or throws UnknownConnectorError for unregistered connector ids", () => {
    expect(getSourceConnector("does-not-exist")).toBeNull();
    expect(() => requireSourceConnector("does-not-exist")).toThrow(
      UnknownConnectorError,
    );
  });
});
