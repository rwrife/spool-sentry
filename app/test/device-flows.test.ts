import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { JSDOM } from "jsdom";

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent === text,
  );
  if (!found) throw new Error(`Missing button: ${text}`);
  return found;
}

function response(data: unknown, ok = true): Response {
  return {
    ok: true,
    status: 200,
    json: async () =>
      ok
        ? { protocol_version: "0.1", request_id: "1", ok: true, data }
        : {
            protocol_version: "0.1",
            request_id: "1",
            ok: false,
            error: {
              code: "presence_required",
              message: "Press the device button",
            },
          },
  } as Response;
}

beforeEach(() => {
  vi.resetModules();
  const dom = new JSDOM(
    '<!doctype html><div id="status-region"></div><main id="main"></main>',
    { url: "http://spool-sentry.local/" },
  );
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("window", dom.window);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("saves a validated empty-spool mass through the device operation", async () => {
  const fetchMock = vi.fn().mockResolvedValue(response({}));
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  const input = document.querySelector<HTMLInputElement>("#empty-mass")!;
  input.value = "430";
  button("Save empty mass").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Empty spool mass saved",
    ),
  );
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/spool");
  expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body as string)).toMatchObject(
    {
      op: "set_empty_mass",
      params: { empty_mass_g: 430 },
      protocol_version: "0.1",
    },
  );
  expect(input.value).toBe("");
});

test("rejects a blank empty-spool mass without writing", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  button("Save empty mass").click();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(document.querySelector("#status-region")?.textContent).toContain(
    "Enter an empty spool mass",
  );
});

test("surfaces presence errors and retains an unsaved mass", async () => {
  const fetchMock = vi.fn().mockResolvedValue(response(null, false));
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  const input = document.querySelector<HTMLInputElement>("#empty-mass")!;
  input.value = "430";
  button("Save empty mass").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Press the device button",
    ),
  );
  expect(input.value).toBe("430");
});

test("calibration captures the sample with its device-issued token", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(response({ token: 123 }))
    .mockResolvedValueOnce(response({}));
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  const tare = button("Start tare step");
  const capture = button("Capture tare");
  expect(capture.disabled).toBe(true);
  tare.click();
  await vi.waitFor(() => expect(capture.disabled).toBe(false));
  expect(tare.disabled).toBe(true);
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/calibration/tare");
  expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body as string).op).toBe(
    "calibration_begin_tare",
  );
  capture.click();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/calibration/capture");
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body as string)).toMatchObject(
    {
      op: "calibration_capture",
      params: { token: 123 },
    },
  );
  await vi.waitFor(() =>
    expect(
      document.querySelector("#calibration-step-status")?.textContent,
    ).toContain("Tare captured"),
  );
  expect(tare.disabled).toBe(false);
});

test("reference calibration matches the firmware range", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  const input = document.querySelector<HTMLInputElement>("#reference-g")!;
  input.value = "49";
  button("Start reference-mass step").click();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(
    document.querySelector("#calibration-step-status")?.textContent,
  ).toContain("between 50 g and 2200 g");
});
