import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { JSDOM } from "jsdom";
import { computeChecksum } from "../src/backup.ts";

const backup = {
  schema_version: "0.1",
  calibration_json: '{"state":"valid"}',
  spool_json: '{"empty_mass_g":430}',
  events_json: '{"events":[]}',
  checksum: 0,
};
backup.checksum = computeChecksum(backup);

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent === text,
  );
  if (!found) throw new Error(`Missing button: ${text}`);
  return found;
}

function selectBackup(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>("#restore-file")!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [{ text: async () => JSON.stringify(backup) }],
  });
  input.dispatchEvent(new window.Event("change"));
  return input;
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
            error: { code: "storage_fault", message: "Storage failed" },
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

test("updates preserve in-progress form values, file selection and focus", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const { render } = await import("../src/main.ts");
  render();
  const note = document.querySelector<HTMLInputElement>("#event-detail")!;
  note.value = "Drying beads";
  note.focus();
  const file = selectBackup();
  render();
  expect(document.querySelector("#event-detail")).toBe(note);
  expect(note.value).toBe("Drying beads");
  expect(document.activeElement).toBe(note);
  expect(document.querySelector("#restore-file")).toBe(file);
  expect(file.files?.length).toBe(1);
});

test("device validates the backup before preview and commit", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(response({ digest: backup.checksum, preview: {} }))
    .mockResolvedValueOnce(response({}));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const { render } = await import("../src/main.ts");
  render();
  selectBackup();
  button("Validate and preview").click();
  await vi.waitFor(() =>
    expect(button("Confirm restore (device commit)").disabled).toBe(false),
  );
  expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/restore/validate");
  expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body as string)).toEqual(
    backup,
  );
  render();
  expect(document.querySelector("#restore-preview")?.textContent).toContain(
    "empty spool mass 430",
  );
  button("Confirm restore (device commit)").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Device confirmed the restore commit",
    ),
  );
  expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/restore/commit");
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body as string)).toEqual({
    digest: backup.checksum,
  });
  expect(button("Confirm restore (device commit)").disabled).toBe(true);
});

test("mismatched validation digest prevents commit", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(response({ digest: backup.checksum + 1, preview: {} }));
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  selectBackup();
  button("Validate and preview").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "digest did not match",
    ),
  );
  expect(button("Confirm restore (device commit)").disabled).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("unsupported protocol prevents a restore from being staged", async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      protocol_version: "1.0",
      request_id: "1",
      ok: true,
      data: { digest: backup.checksum, preview: {} },
    }),
  });
  vi.stubGlobal("fetch", fetchMock);
  const { render } = await import("../src/main.ts");
  render();
  selectBackup();
  button("Validate and preview").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Device speaks protocol 1.0",
    ),
  );
  expect(button("Confirm restore (device commit)").disabled).toBe(true);
});

test("failed commit preserves the validated preview for retry", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(response({ digest: backup.checksum, preview: {} }))
    .mockResolvedValueOnce(response(null, false))
    .mockResolvedValueOnce(response({}));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const { render } = await import("../src/main.ts");
  render();
  selectBackup();
  button("Validate and preview").click();
  await vi.waitFor(() =>
    expect(button("Confirm restore (device commit)").disabled).toBe(false),
  );
  button("Confirm restore (device commit)").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Storage failed",
    ),
  );
  expect(button("Confirm restore (device commit)").disabled).toBe(false);
  expect(document.querySelector("#restore-preview")?.textContent).toContain(
    "empty spool mass 430",
  );
  button("Confirm restore (device commit)").click();
  await vi.waitFor(() =>
    expect(document.querySelector("#status-region")?.textContent).toContain(
      "Device confirmed the restore commit",
    ),
  );
});
