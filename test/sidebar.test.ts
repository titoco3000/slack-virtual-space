import { describe, expect, test } from "bun:test";
import { mapTitle } from "../src/ui/sidebar";

describe("map title", () => {
  test("replaces the page name and keeps Slack's unread markers", () => {
    expect(mapTitle("Activity - Acme - Slack")).toBe("Map - Acme - Slack");
    expect(mapTitle("* Activity - Acme - Slack")).toBe("* Map - Acme - Slack");
    expect(mapTitle("! general (Channel) - Acme - Slack")).toBe("! Map - Acme - Slack");
    expect(mapTitle("(3) Activity - Acme - Slack")).toBe("(3) Map - Acme - Slack");
    expect(mapTitle("Slack")).toBe("Map - Slack");
  });
});
