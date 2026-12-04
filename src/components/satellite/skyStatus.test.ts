import { describe, expect, it } from "vitest";
import { skyViewState, type SkyViewFacts } from "./skyStatus";

const LIVE: SkyViewFacts = {
  viewingHistory: false,
  stale: false,
  unsupported: false,
  hasSurvey: true,
  fractionObstructed: 0,
};

describe("skyViewState", () => {
  it("is live with the controls hint and clear-sky advice by default", () => {
    expect(skyViewState(LIVE)).toEqual({
      status: "live",
      stageMessage: null,
      hintKey: "satellite.controlsHint",
      obstructionNoteKey: "satellite.clearViewNote",
    });
  });

  it("goes offline while the dish is not answering", () => {
    expect(skyViewState({ ...LIVE, stale: true }).status).toBe("offline");
  });

  it("calls a scrubbed snapshot history even while the dish is offline", () => {
    const state = skyViewState({ ...LIVE, viewingHistory: true, stale: true });
    expect(state.status).toBe("history");
    expect(state.hintKey).toBe("satellite.timeLapse");
    expect(state.obstructionNoteKey).toBeNull();
  });

  it("explains obstructions from half a percent up", () => {
    expect(skyViewState({ ...LIVE, fractionObstructed: 0.0049 }).obstructionNoteKey).toBe(
      "satellite.clearViewNote",
    );
    expect(skyViewState({ ...LIVE, fractionObstructed: 0.005 }).obstructionNoteKey).toBe(
      "obstruction.obstructedNote",
    );
  });

  it("holds a message in the stage until there is a sky to draw", () => {
    const waiting = skyViewState({ ...LIVE, hasSurvey: false });
    expect(waiting.stageMessage).toBe("satellite.waitingForMap");
    expect(waiting.obstructionNoteKey).toBeNull();
    expect(skyViewState({ ...LIVE, hasSurvey: false, unsupported: true }).stageMessage).toBe(
      "satellite.noWebGl",
    );
  });
});
