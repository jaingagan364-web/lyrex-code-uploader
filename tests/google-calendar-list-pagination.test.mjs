import assert from "node:assert/strict";
import test from "node:test";

import { canUseCalendarForFreeBusy, isFebilyAppointmentsCalendar, listGoogleCalendarItems } from "../src/lib/google-calendar-server.ts";

test("loads writable calendars from every Google Calendar list page", async (t) => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push({ url, init });

    if (!url.searchParams.has("pageToken")) {
      return new Response(JSON.stringify({
        items: [{ id: "primary", accessRole: "owner" }],
        nextPageToken: "second-page",
      }), { status: 200, headers: { "content-type": "application/json" } });
    }

    assert.equal(url.searchParams.get("pageToken"), "second-page");
    return new Response(JSON.stringify({
      items: [
        { id: "shared-writer", accessRole: "writer" },
        { id: "read-only", accessRole: "reader" },
        { id: "free-busy-only", accessRole: "freeBusyReader" },
        { id: "febily-created", accessRole: "owner", description: "febily:appointments-calendar:business-id" },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const calendars = await listGoogleCalendarItems(
    "test-access-token",
    "items(id,description,accessRole),nextPageToken",
  );

  assert.deepEqual(calendars, [
    { id: "primary", accessRole: "owner" },
    { id: "shared-writer", accessRole: "writer" },
    { id: "read-only", accessRole: "reader" },
    { id: "free-busy-only", accessRole: "freeBusyReader" },
    { id: "febily-created", accessRole: "owner", description: "febily:appointments-calendar:business-id" },
  ]);
  assert.equal(requests.length, 2);

  for (const request of requests) {
    assert.equal(request.url.origin, "https://www.googleapis.com");
    assert.equal(request.url.pathname, "/calendar/v3/users/me/calendarList");
    assert.equal(request.url.searchParams.get("maxResults"), "250");
    assert.equal(
      request.url.searchParams.get("fields"),
      "items(id,description,accessRole),nextPageToken",
    );
    assert.equal(request.init.headers.authorization, "Bearer test-access-token");
  }
});

test("returns an empty list when Google returns no calendar items", async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async () => new Response(JSON.stringify({}), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  assert.deepEqual(
    await listGoogleCalendarItems("test-access-token", "items(id),nextPageToken"),
    [],
  );
});

test("fails closed when Google repeats a calendar-list page token", async (t) => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ nextPageToken: "repeat-me" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  await assert.rejects(
    listGoogleCalendarItems("test-access-token", "items(id),nextPageToken"),
    (error) => error?.code === "calendar_list_pagination_invalid",
  );
  assert.equal(calls, 2);
});

test("fails closed when the calendar list exceeds the bounded page count", async (t) => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  t.after(() => {
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ nextPageToken: "page-" + (calls + 1) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  await assert.rejects(
    listGoogleCalendarItems("test-access-token", "items(id),nextPageToken"),
    (error) => error?.code === "calendar_list_too_large",
  );
  assert.equal(calls, 20);
});


test("supports read-only free/busy access and identifies Febily-managed calendars", () => {
  assert.equal(canUseCalendarForFreeBusy("freeBusyReader"), true);
  assert.equal(canUseCalendarForFreeBusy("reader"), true);
  assert.equal(canUseCalendarForFreeBusy("writer"), true);
  assert.equal(canUseCalendarForFreeBusy("owner"), true);
  assert.equal(canUseCalendarForFreeBusy("none"), false);
  assert.equal(isFebilyAppointmentsCalendar("febily:appointments-calendar:business-id"), true);
  assert.equal(isFebilyAppointmentsCalendar("ordinary salon calendar"), false);
});
