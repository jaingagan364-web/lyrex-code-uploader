import assert from "node:assert/strict";
import test from "node:test";

import {
  getEffectiveBookingCustomerName,
  isDesignatedStagingTestCallbackPhone,
  isFebilyStagingVerificationBusiness,
  STAGING_TEST_CALLBACK_PHONE,
  STAGING_TEST_CALLBACK_PHONE_SPOKEN,
} from "../src/lib/staging-test-phone.ts";

const testBusiness = {
  business_name: "Febily Sandbox QA Salon",
  receptionist_instructions:
    "This is a test business for Febily Sandbox billing verification. Do not initiate or receive real customer phone calls.",
};

test("enables the staging fixture only for the exact isolated Preview business marker", () => {
  assert.equal(isFebilyStagingVerificationBusiness(testBusiness, "preview"), true);
  assert.equal(isFebilyStagingVerificationBusiness(testBusiness, "production"), false);
  assert.equal(isFebilyStagingVerificationBusiness(testBusiness, "development"), false);
  assert.equal(isFebilyStagingVerificationBusiness(testBusiness, undefined, "preview"), true);
  assert.equal(isFebilyStagingVerificationBusiness(testBusiness, undefined, "production"), false);
  assert.equal(isFebilyStagingVerificationBusiness({
    ...testBusiness,
    business_name: "Another Salon",
  }, "preview"), false);
  assert.equal(isFebilyStagingVerificationBusiness({
    receptionist_instructions: "Do not initiate or receive real customer phone calls.",
    business_name: "Febily Sandbox QA Salon",
  }, "preview"), false);
  assert.equal(isFebilyStagingVerificationBusiness({
    receptionist_instructions: "This is a test business for Febily Sandbox billing verification.",
  }, "preview"), false);
});

test("recognizes only the designated fictional staging callback number", () => {
  assert.equal(STAGING_TEST_CALLBACK_PHONE, "+12025550143");
  assert.equal(STAGING_TEST_CALLBACK_PHONE_SPOKEN, "202-555-0143");
  assert.equal(isDesignatedStagingTestCallbackPhone("202-555-0143"), true);
  assert.equal(isDesignatedStagingTestCallbackPhone("+1 (202) 555-0143"), true);
  assert.equal(isDesignatedStagingTestCallbackPhone("202 555 0143"), true);
  assert.equal(isDesignatedStagingTestCallbackPhone("12025550143"), true);
  assert.equal(isDesignatedStagingTestCallbackPhone("202-555-0123"), false);
  assert.equal(isDesignatedStagingTestCallbackPhone("+1 415-555-0123"), false);
  assert.equal(isDesignatedStagingTestCallbackPhone("202-555-0144"), false);
  assert.equal(isDesignatedStagingTestCallbackPhone("not a phone number"), false);
  assert.equal(isDesignatedStagingTestCallbackPhone(null), false);
});


test("forces the synthetic customer identity only for the isolated staging booking", () => {
  assert.equal(
    getEffectiveBookingCustomerName("A real person", true),
    "Staging Test Customer",
  );
  assert.equal(
    getEffectiveBookingCustomerName("", true),
    "Staging Test Customer",
  );
  assert.equal(
    getEffectiveBookingCustomerName("  Jordan Vale  ", false),
    "Jordan Vale",
  );
  assert.equal(getEffectiveBookingCustomerName("", false), null);
  assert.equal(getEffectiveBookingCustomerName("x".repeat(101), false), null);
  assert.equal(getEffectiveBookingCustomerName(null, false), null);
});
