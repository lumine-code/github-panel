"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/build-status.test.js.
const {
  buildStatusFromStatusContext,
  buildStatusFromCheckResult,
  combineBuildStatuses,
} = require("../../lib/models/build-status.js");

describe("BuildStatus", () => {
  it("interprets an EXPECTED status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "EXPECTED" }), {
      icon: "primitive-dot",
      classSuffix: "pending",
    });
  });

  it("interprets a PENDING status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "PENDING" }), {
      icon: "primitive-dot",
      classSuffix: "pending",
    });
  });

  it("interprets a SUCCESS status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "SUCCESS" }), {
      icon: "check",
      classSuffix: "success",
    });
  });

  it("interprets an ERROR status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "ERROR" }), {
      icon: "alert",
      classSuffix: "failure",
    });
  });

  it("interprets a FAILURE status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "FAILURE" }), {
      icon: "x",
      classSuffix: "failure",
    });
  });

  it("interprets an unexpected status context", () => {
    assert.deepEqual(buildStatusFromStatusContext({ state: "UNEXPECTED" }), {
      icon: "unverified",
      classSuffix: "pending",
    });
  });

  it("interprets a QUEUED check result", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "QUEUED" }), {
      icon: "primitive-dot",
      classSuffix: "pending",
    });
  });

  it("interprets a REQUESTED check result", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "REQUESTED" }), {
      icon: "primitive-dot",
      classSuffix: "pending",
    });
  });

  it("interprets an IN_PROGRESS check result", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "IN_PROGRESS" }), {
      icon: "primitive-dot",
      classSuffix: "pending",
    });
  });

  it("interprets a SUCCESS check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "SUCCESS" }), {
      icon: "check",
      classSuffix: "success",
    });
  });

  it("interprets a FAILURE check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "FAILURE" }), {
      icon: "x",
      classSuffix: "failure",
    });
  });

  it("interprets a TIMED_OUT check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "TIMED_OUT" }), {
      icon: "alert",
      classSuffix: "failure",
    });
  });

  it("interprets a CANCELLED check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "CANCELLED" }), {
      icon: "alert",
      classSuffix: "failure",
    });
  });

  it("interprets an ACTION_REQUIRED check conclusion", () => {
    assert.deepEqual(
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "ACTION_REQUIRED" }),
      {
        icon: "bell",
        classSuffix: "failure",
      },
    );
  });

  it("interprets a NEUTRAL check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "NEUTRAL" }), {
      icon: "dash",
      classSuffix: "neutral",
    });
  });

  it("interprets an unexpected check status", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "WAT" }), {
      icon: "unverified",
      classSuffix: "pending",
    });
  });

  it("interprets an unexpected check conclusion", () => {
    assert.deepEqual(buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "HUH" }), {
      icon: "unverified",
      classSuffix: "pending",
    });
  });

  describe("combine", () => {
    const actionRequireds = [
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "ACTION_REQUIRED" }),
    ];
    const pendings = [
      buildStatusFromCheckResult({ status: "QUEUED" }),
      buildStatusFromCheckResult({ status: "IN_PROGRESS" }),
      buildStatusFromCheckResult({ status: "REQUESTED" }),
      buildStatusFromStatusContext({ state: "EXPECTED" }),
      buildStatusFromStatusContext({ state: "PENDING" }),
    ];
    const errors = [
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "TIMED_OUT" }),
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "CANCELLED" }),
      buildStatusFromStatusContext({ state: "ERROR" }),
    ];
    const failures = [
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "FAILURE" }),
      buildStatusFromStatusContext({ state: "FAILURE" }),
    ];
    const successes = [
      buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "SUCCESS" }),
      buildStatusFromStatusContext({ state: "SUCCESS" }),
    ];
    const neutrals = [buildStatusFromCheckResult({ status: "COMPLETED", conclusion: "NEUTRAL" })];

    it("combines nothing into NEUTRAL", () => {
      assert.deepEqual(combineBuildStatuses(), { icon: "dash", classSuffix: "neutral" });
    });

    it("combines anything and ACTION_REQUIRED into ACTION_REQUIRED", () => {
      const all = [
        ...actionRequireds,
        ...pendings,
        ...errors,
        ...failures,
        ...successes,
        ...neutrals,
      ];

      const actionRequired = buildStatusFromCheckResult({
        status: "COMPLETED",
        conclusion: "ACTION_REQUIRED",
      });
      for (const buildStatus of all) {
        assert.deepEqual(combineBuildStatuses(buildStatus, actionRequired), {
          icon: "bell",
          classSuffix: "failure",
        });
        assert.deepEqual(combineBuildStatuses(actionRequired, buildStatus), {
          icon: "bell",
          classSuffix: "failure",
        });
      }
    });

    it("combines anything but ACTION_REQUIRED and ERROR into ERROR", () => {
      const rest = [...errors, ...pendings, ...failures, ...successes, ...neutrals];

      for (const errorStatus of errors) {
        for (const otherStatus of rest) {
          assert.deepEqual(combineBuildStatuses(otherStatus, errorStatus), {
            icon: "alert",
            classSuffix: "failure",
          });
          assert.deepEqual(combineBuildStatuses(errorStatus, otherStatus), {
            icon: "alert",
            classSuffix: "failure",
          });
        }
      }
    });

    it("combines anything but ACTION_REQUIRED or ERROR and FAILURE into FAILURE", () => {
      const rest = [...pendings, ...failures, ...successes, ...neutrals];

      for (const failureStatus of failures) {
        for (const otherStatus of rest) {
          assert.deepEqual(combineBuildStatuses(otherStatus, failureStatus), {
            icon: "x",
            classSuffix: "failure",
          });
          assert.deepEqual(combineBuildStatuses(failureStatus, otherStatus), {
            icon: "x",
            classSuffix: "failure",
          });
        }
      }
    });

    it("combines anything but ACTION_REQUIRED, ERROR, or FAILURE and PENDING into PENDING", () => {
      const rest = [...pendings, ...successes, ...neutrals];

      for (const pendingStatus of pendings) {
        for (const otherStatus of rest) {
          assert.deepEqual(combineBuildStatuses(otherStatus, pendingStatus), {
            icon: "primitive-dot",
            classSuffix: "pending",
          });
          assert.deepEqual(combineBuildStatuses(pendingStatus, otherStatus), {
            icon: "primitive-dot",
            classSuffix: "pending",
          });
        }
      }
    });

    it("combines SUCCESSes into SUCCESS", () => {
      const rest = [...successes, ...neutrals];

      for (const successStatus of successes) {
        for (const otherStatus of rest) {
          assert.deepEqual(combineBuildStatuses(otherStatus, successStatus), {
            icon: "check",
            classSuffix: "success",
          });
          assert.deepEqual(combineBuildStatuses(successStatus, otherStatus), {
            icon: "check",
            classSuffix: "success",
          });
        }
      }
    });

    it("ignores NEUTRAL", () => {
      const all = [
        ...actionRequireds,
        ...pendings,
        ...errors,
        ...failures,
        ...successes,
        ...neutrals,
      ];

      for (const neutralStatus of neutrals) {
        for (const otherStatus of all) {
          assert.deepEqual(combineBuildStatuses(otherStatus, neutralStatus), otherStatus);
          assert.deepEqual(combineBuildStatuses(neutralStatus, otherStatus), otherStatus);
        }
      }
    });

    it("combines NEUTRALs into NEUTRAL", () => {
      assert.deepEqual(combineBuildStatuses(neutrals[0], neutrals[0]), {
        icon: "dash",
        classSuffix: "neutral",
      });
    });
  });
});
