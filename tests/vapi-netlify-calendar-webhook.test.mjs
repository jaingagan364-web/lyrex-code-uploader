import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

import { getVapiCalendarToolConfiguration } from "../src/lib/vapi-calendar-tool-config.ts";

const common = {
  VAPI_CALENDAR_TOOLS_ENABLED: "true",
  VAPI_CALENDAR_TOOL_CREDENTIAL_ID: "cred_febily_calendar",
  VAPI_CALENDAR_TOOL_TOKEN: "test-only-calendar-token",
};

test("Netlify Preview uses its configured canonical URL without a Vercel bypass", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    SITE_ID: "netlify-test-site-id",
    APP_DEPLOYMENT_ENV: "preview",
    APP_BASE_URL: "https://lyrex-code-uploader.netlify.app",
    VAPI_NETLIFY_CALLBACKS_ENABLED: "true",
  });

  assert.deepEqual(configuration, {
    credentialId: "cred_febily_calendar",
    webhookUrl: "https://lyrex-code-uploader.netlify.app/api/vapi/calendar-tools",
    token: "test-only-calendar-token",
  });
});

test("Netlify Preview keeps external callbacks disabled without the additional explicit opt-in", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    SITE_ID: "netlify-test-site-id",
    APP_DEPLOYMENT_ENV: "preview",
    APP_BASE_URL: "https://lyrex-code-uploader.netlify.app",
  });
  assert.equal(configuration, null);
});

test("Vercel Preview retains the per-deployment origin and protection bypass", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    VERCEL_ENV: "preview",
    APP_DEPLOYMENT_ENV: "preview",
    APP_BASE_URL: "https://calendar-staging.febily.com",
    VERCEL_BRANCH_URL: "febily-code-uploader-git-preview-febily.vercel.app",
    VERCEL_AUTOMATION_BYPASS_SECRET: "test-bypass",
  });

  assert.ok(configuration);
  const url = new URL(configuration.webhookUrl);
  assert.equal(url.origin, "https://febily-code-uploader-git-preview-febily.vercel.app");
  assert.equal(url.pathname, "/api/vapi/calendar-tools");
  assert.equal(url.searchParams.get("x-vercel-protection-bypass"), "test-bypass");
});

test("Netlify Preview refuses an untrusted configured application URL", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    APP_DEPLOYMENT_ENV: "preview",
    APP_BASE_URL: "https://attacker.example",
  });
  assert.equal(configuration, null);
});

test("calendar tools remain disabled unless explicitly enabled", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    VAPI_CALENDAR_TOOLS_ENABLED: "false",
    APP_DEPLOYMENT_ENV: "preview",
    APP_BASE_URL: "https://lyrex-code-uploader.netlify.app",
  });
  assert.equal(configuration, null);
});

import { isNetlifyExternalCallbackAllowed } from "../src/lib/deployment-environment.ts";

const calendarToolsSource = readFileSync(
  new URL("../src/lib/vapi-calendar-tools.ts", import.meta.url),
  "utf8",
);
const calendarWebhookSource = readFileSync(
  new URL("../src/routes/api/vapi/calendar-tools.ts", import.meta.url),
  "utf8",
);

test("invalid callback numbers return specific retry guidance without ending the call", () => {
  assert.match(calendarToolsSource, /jsonRetryableError\(/);
  assert.match(calendarToolsSource, /could not be validated as a US number or a complete international number/);
  assert.match(calendarToolsSource, /Is it a US number or from another country/);
  assert.match(calendarToolsSource, /plus sign and country calling code/);
  assert.match(calendarWebhookSource, /retryCallerMessage/);
  assert.match(calendarWebhookSource, /createVapiToolCallFailure\([\s\S]*retryCallerMessage[\s\S]*false/);
});

test("external callbacks remain enabled by default outside Netlify", () => {
  for (const optIn of [
    "VAPI_NETLIFY_CALLBACKS_ENABLED",
    "PADDLE_NETLIFY_CALLBACKS_ENABLED",
    "GOOGLE_NETLIFY_CALLBACKS_ENABLED",
  ]) {
    assert.equal(isNetlifyExternalCallbackAllowed({}, optIn), true);
    assert.equal(isNetlifyExternalCallbackAllowed({ VERCEL_ENV: "preview" }, optIn), true);
    assert.equal(isNetlifyExternalCallbackAllowed({ VERCEL_ENV: "production" }, optIn), true);
  }
});

test("Netlify external callbacks require an exact provider-specific true opt-in", () => {
  for (const optIn of [
    "VAPI_NETLIFY_CALLBACKS_ENABLED",
    "PADDLE_NETLIFY_CALLBACKS_ENABLED",
    "GOOGLE_NETLIFY_CALLBACKS_ENABLED",
  ]) {
    assert.equal(isNetlifyExternalCallbackAllowed({ SITE_ID: "netlify-test-site-id" }, optIn), false);
    assert.equal(isNetlifyExternalCallbackAllowed({ SITE_ID: "netlify-test-site-id", [optIn]: "false" }, optIn), false);
    assert.equal(isNetlifyExternalCallbackAllowed({ SITE_ID: "netlify-test-site-id", [optIn]: "TRUE" }, optIn), false);
    assert.equal(isNetlifyExternalCallbackAllowed({ SITE_ID: "netlify-test-site-id", [optIn]: " true " }, optIn), false);
    assert.equal(isNetlifyExternalCallbackAllowed({ SITE_ID: "netlify-test-site-id", [optIn]: "true" }, optIn), true);
  }
});

test("Netlify build-only marker does not substitute for runtime Site ID", () => {
  for (const optIn of [
    "VAPI_NETLIFY_CALLBACKS_ENABLED",
    "PADDLE_NETLIFY_CALLBACKS_ENABLED",
    "GOOGLE_NETLIFY_CALLBACKS_ENABLED",
  ]) {
    assert.equal(isNetlifyExternalCallbackAllowed({ NETLIFY: "true" }, optIn), true);
  }
});

test("Production Vapi callbacks use the exact configured callback-only hostname", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    VERCEL_ENV: "production",
    APP_DEPLOYMENT_ENV: "production",
    APP_BASE_URL: "https://www.febily.com",
    CALLBACK_ONLY_HOST: "hooks.febily.com",
    VAPI_PUBLIC_WEBHOOK_BASE_URL: "https://hooks.febily.com",
  });

  assert.ok(configuration);
  assert.equal(
    configuration.webhookUrl,
    "https://hooks.febily.com/api/vapi/calendar-tools",
  );
});

test("callback-only mode refuses to fall back to the application URL", () => {
  const configuration = getVapiCalendarToolConfiguration({
    ...common,
    VERCEL_ENV: "production",
    APP_DEPLOYMENT_ENV: "production",
    APP_BASE_URL: "https://www.febily.com",
    CALLBACK_ONLY_HOST: "hooks.febily.com",
  });

  assert.equal(configuration, null);
});

test("callback-only mode rejects a Vapi URL that does not match the guarded hostname", () => {
  for (const publicWebhookBaseUrl of [
    "https://www.febily.com",
    "http://hooks.febily.com",
    "https://hooks.febily.com/api",
  ]) {
    const configuration = getVapiCalendarToolConfiguration({
      ...common,
      VERCEL_ENV: "production",
      APP_DEPLOYMENT_ENV: "production",
      APP_BASE_URL: "https://www.febily.com",
      CALLBACK_ONLY_HOST: "hooks.febily.com",
      VAPI_PUBLIC_WEBHOOK_BASE_URL: publicWebhookBaseUrl,
    });
    assert.equal(configuration, null, publicWebhookBaseUrl);
  }
});


test("Netlify provider callback routes require the matching explicit opt-in before processing", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const routeGuards = [
    ["../src/routes/api/paddle/webhook.ts", "../src/lib/paddle-webhook-handler.ts", "PADDLE_NETLIFY_CALLBACKS_ENABLED"],
    ["../src/routes/api/calendar/google/connect.ts", null, "GOOGLE_NETLIFY_CALLBACKS_ENABLED"],
    ["../src/routes/api/calendar/google/callback.ts", null, "GOOGLE_NETLIFY_CALLBACKS_ENABLED"],
    ["../src/routes/api/vapi/usage.ts", null, "VAPI_NETLIFY_CALLBACKS_ENABLED"],
    ["../src/routes/api/vapi/calendar-tools.ts", null, "VAPI_NETLIFY_CALLBACKS_ENABLED"],
    ["../src/routes/api/vapi/assistant-request.ts", null, "VAPI_NETLIFY_CALLBACKS_ENABLED"],
  ];
  for (const [path, handlerPath, optIn] of routeGuards) {
    const source = read(path) + (handlerPath ? read(handlerPath) : "");
    assert.match(source, /isNetlifyExternalCallbackAllowed/);
    assert.ok(source.includes(optIn), path + " must require " + optIn);
  }
});



test("Vapi booking webhook validates the complete tool batch before dispatch", () => {
  const source = readFileSync(
    new URL("../src/routes/api/vapi/calendar-tools.ts", import.meta.url),
    "utf8",
  );
  const invalidBatch = source.indexOf("if (hasInvalidVapiToolCallBatch(toolCalls))");
  const unsafeBookingBatch = source.indexOf("if (hasUnsafeBookingToolBatch(toolCalls))");
  const dispatch = source.indexOf("const outcome = await dispatchCalendarTool(");

  assert.ok(invalidBatch >= 0, "malformed calls and duplicate IDs must be rejected");
  assert.ok(unsafeBookingBatch > invalidBatch, "mixed or repeated booking batches must be rejected after validation");
  assert.ok(dispatch > unsafeBookingBatch, "no calendar tool may dispatch before both whole-batch guards");
  assert.equal(
    source.split("createVapiCalendarToolCallFailure(").length - 1,
    3,
    "mixed batches, dispatch failures, and route exceptions must use the fixed booking failure policy",
  );
});

test("only errors after Calendar booking dispatch starts are described as ambiguous external writes", () => {
  const source = readFileSync(
    new URL("../src/routes/api/vapi/calendar-tools.ts", import.meta.url),
    "utf8",
  );

  const dispatchState = source.indexOf("let bookingDispatchStarted = false;");
  const assistantVerification = source.indexOf("const { businessId } = await fetchVapiAssistant(assistantId);");
  const preflightBusinessLookup = source.indexOf("const business = await getCalendarBusiness(");
  const bookingDispatchMarker = source.indexOf(
    'if (name === "calendar_set_appointment") {',
    dispatchState,
  );
  const dispatch = source.indexOf("const outcome = await dispatchCalendarTool(", bookingDispatchMarker);
  const catchBlock = source.indexOf('[vapi-calendar-tools] Tool request failed');
  const ambiguousCallerMessage = source.indexOf(
    "isBooking && bookingDispatchStarted",
    catchBlock,
  );

  assert.ok(dispatchState >= 0);
  assert.ok(dispatchState < assistantVerification);
  assert.ok(assistantVerification < preflightBusinessLookup);
  assert.ok(preflightBusinessLookup < bookingDispatchMarker);
  assert.ok(bookingDispatchMarker < dispatch);
  assert.ok(catchBlock > dispatch);
  assert.ok(ambiguousCallerMessage > catchBlock);
  const catchCondition = source.slice(ambiguousCallerMessage, ambiguousCallerMessage + 300);
  assert.ok(catchCondition.includes('? "I can\'t verify whether that appointment was created.'));
  assert.ok(catchCondition.includes(": undefined"));

});

test("early Vapi booking errors identify normalized nested and legacy function names", () => {
  const source = readFileSync(
    new URL("../src/routes/api/vapi/calendar-tools.ts", import.meta.url),
    "utf8",
  );
  assert.ok(source.includes("getVapiToolCallName(toolCall)"));
  assert.ok(source.includes("createVapiToolCallFailures(toolCalls, message)"));
});
