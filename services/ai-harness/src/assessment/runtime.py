"""Single-process, synthetic-only RC2 Worker adapter. External inference requires the approved Gemini demo profile."""
from contextlib import nullcontext
from datetime import datetime, timezone
from hashlib import sha256
import json
import re
from threading import Lock
from time import monotonic
from uuid import UUID

from jsonschema import Draft202012Validator, FormatChecker

from ..config import Settings
from ..prompts.registry import PromptRegistry
from ..providers.gemini import MODEL, mock_gemini, scripted_transport
from ..providers.mock_provider import MockProvider
from ..providers.gemini_worker import WorkerGemini, sample_digest, worker_gemini
from .score_mock import score_run, unique_fields
from .worker_evidence import source_lines


class Rejected(Exception):
    def __init__(self, status, code, *, retryable=False):
        self.status, self.code, self.retryable = status, code, retryable
        self.attempt = None
        super().__init__(code)


def digest(value):
    # RC2 uses fixed ASCII property names, integer numbers and decimal strings.
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return sha256(encoded.encode("utf-8")).hexdigest()


def timestamp(value):
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)", value):
        raise Rejected(422, "INVALID_TIMESTAMP")
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        raise Rejected(422, "INVALID_TIMESTAMP") from None


class ProviderAttempt:
    """One fresh provider per reservation. Byte bounds are conservative estimates, not settlement."""

    def __init__(self, provider, grant, deadline, max_output):
        self.provider = provider
        self.remaining = grant.copy()
        self.deadline = deadline
        self.max_output = max_output
        self.repairs = []

    def check_time(self):
        if monotonic() >= self.deadline:
            raise Rejected(504, "DEADLINE_EXCEEDED")

    def generate(self, prompt):
        self.check_time()
        # A byte cap is conservative for synthetic tests. It is not provider usage proof.
        size = len(prompt.encode("utf-8"))
        if self.remaining["llm_calls"] < 1 or size > min(32000, self.remaining["input_tokens"]):
            raise Rejected(422, "BUDGET_EXHAUSTED")
        self.remaining["llm_calls"] -= 1
        self.remaining["input_tokens"] -= size
        error = json.loads(prompt)["error"]
        if error:
            self.repairs.append(error)
        live = isinstance(self.provider, WorkerGemini)
        try:
            if live:
                limit = min(self.max_output, self.remaining["output_tokens"])
                if limit <= 0:
                    raise Rejected(422, "BUDGET_EXHAUSTED")
                reply = self.provider.generate(prompt, output_limit=limit)
                self.check_time()
            else:
                reply = self.provider.generate(prompt)
        except ValueError as exc:
            if live:
                if str(exc) == "DEADLINE_EXCEEDED":
                    raise Rejected(504, "DEADLINE_EXCEEDED") from None
                if str(exc) == "FREE_TIER_UNVERIFIED":
                    raise Rejected(503, "FREE_TIER_UNVERIFIED") from None
                raise Rejected(503, "GEMINI_UNAVAILABLE") from None
            code = "MOCK_SCRIPT_EXHAUSTED" if str(exc) == "fixture exhausted" else "INVALID_MOCK_RESPONSE"
            raise Rejected(503, code) from None
        if reply["status"] == "TIMEOUT":
            raise Rejected(504, "PROVIDER_TIMEOUT", retryable=True)
        if reply["status"] in {"RATE_LIMIT", "AUTH_ERROR"}:
            if live:
                code = "GEMINI_QUOTA_EXCEEDED" if reply["status"] == "RATE_LIMIT" else "GEMINI_AUTH_ERROR"
                raise Rejected(503, code)
            raise Rejected(503, "PROVIDER_UNAVAILABLE", retryable=reply["status"] == "RATE_LIMIT")
        output_size = len(json.dumps(reply, ensure_ascii=False).encode("utf-8"))
        if output_size > min(self.max_output, self.remaining["output_tokens"]):
            raise Rejected(422, "BUDGET_EXHAUSTED")
        self.remaining["output_tokens"] -= output_size
        return reply


class AssessmentRuntime:
    def __init__(self, settings: Settings, instance: UUID):
        self.folder = settings.schema_dir
        self.registry = PromptRegistry(self.folder.parent)
        self.epoch = str(settings.deployment_epoch)
        self.instance = str(instance)
        self.lock = Lock()
        self.used = {}
        self.validators = {}
        for name in ("ai_assessment_request", "ai_assessment_response", "ai_error", "ai_readiness",
                     "t6_evidence_snapshot", "ai_criterion_candidate", "ai_feedback_candidate",
                     "ai_viva_candidate", "ai_validated_output"):
            path = self.folder / f"{name}.schema.json"
            schema = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
            Draft202012Validator.check_schema(schema)
            self.validators[name] = Draft202012Validator(schema, format_checker=FormatChecker())
        self.gemini = settings.gemini
        if self.gemini:
            for name in ("ai_assessment_request", "t6_evidence_snapshot"):
                props = self.validators[name].schema["properties"]
                if name == "ai_assessment_request":
                    props = props["snapshot"]["properties"]
                if "GEMINI" not in props["model_profile"]["properties"]["provider"]["enum"]:
                    raise ValueError("GEMINI_SCHEMA_REQUIRED")
        else:
            script = json.loads(settings.mock_script.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
            self.script = script["OFFICIAL"]
            self.mock_adapter = settings.mock_adapter
            MockProvider(self.script)
        self.check("ai_readiness", {"deployment_epoch": self.epoch,
                                    "service_instance_id": self.instance, "status": "ready"})

    @classmethod
    def load(cls, settings, instance):
        if not settings.mock_script and not settings.gemini:
            return None
        if not settings.schema_dir:
            raise ValueError("TV3_SCHEMA_DIR required for assessment")
        return cls(settings, instance)

    def check(self, name, value):
        if not self.validators[name].is_valid(value):
            if name == "ai_assessment_request":
                raise Rejected(422, "INVALID_REQUEST")
            raise Rejected(503, "INVALID_RESPONSE")

    def assess(self, payload, request_id, started):
        if not self.lock.acquire(blocking=False):
            raise Rejected(503, "HARNESS_BUSY", retryable=True)
        try:
            return self._assess(payload, request_id, started)
        finally:
            self.lock.release()

    def _assess(self, payload, request_id, started):
        self.check("ai_assessment_request", payload)
        snap = payload["snapshot"]
        binding = payload["binding"]
        reservation = payload["budget_reservation"]
        grant = reservation["granted"]
        profile = snap["model_profile"]
        official = (payload["mode"] == snap["mode"] == "OFFICIAL" and snap["experiment_method"] is None)
        if self.gemini:
            if (not official or profile["provider"] != "GEMINI" or profile["model_id"] != MODEL
                    or grant["cost_micro_usd"] != "0" or profile["price_schedule_sha256"] is not None
                    or any(profile["parameters"][k] is not None for k in ("seed", "temperature", "top_p"))):
                raise Rejected(422, "GEMINI_PROFILE_REQUIRED")
        elif not official or profile["provider"] != "MOCK" or grant["cost_micro_usd"] is not None:
            raise Rejected(422, "MOCK_OFFICIAL_ONLY")
        if (payload["request_id"] != request_id or binding != reservation["binding"]
                or binding["deployment_epoch"] != self.epoch or binding["service_instance_id"] != self.instance
                or binding["snapshot_sha256"] != digest(snap)
                or binding["profile_sha256"] != snap["profile_sha256"]):
            raise Rejected(409, "BINDING_MISMATCH")
        try:
            self.registry.select("OFFICIAL", snap["prompt_version"], snap["prompt_sha256"])
        except ValueError:
            raise Rejected(409, "PROMPT_MISMATCH") from None

        created = timestamp(reservation["created_at"])
        expiry = timestamp(reservation["deadline_at"])
        now = datetime.now(timezone.utc)
        if expiry <= now or expiry <= created:
            raise Rejected(504, "DEADLINE_EXCEEDED")
        if created > now or (expiry - created).total_seconds() > 600:
            raise Rejected(422, "INVALID_RESERVATION")
        if not all(grant[k] for k in ("llm_calls", "input_tokens", "output_tokens")):
            raise Rejected(422, "BUDGET_EXHAUSTED")
        deadline = min(started + 170, monotonic() + (expiry - now).total_seconds())
        source = snap["source_code"]
        if (len(source.encode("utf-8")) > 256 * 1024 or source.startswith("\ufeff")
                or "\x00" in source or re.search(r"\r(?!\n)", source)):
            raise Rejected(422, "INVALID_SOURCE_CONTENT")
        similarity = snap["similarity_evidence"]
        if not similarity or not snap["static_evidence"] or not snap["sandbox_evidence"]:
            raise Rejected(422, "INSUFFICIENT_EVIDENCE")
        if self.gemini and sample_digest(snap) not in self.gemini.approved:
            raise Rejected(422, "SYNTHETIC_SAMPLE_REQUIRED")
        lines = len(source_lines(source))
        for span in similarity["matched_lines"]:
            if not 1 <= span["from_line"] <= span["to_line"] <= lines:
                raise Rejected(422, "INVALID_MATCHED_LINES")

        # Atomic within this single instance. A restart changes instance_id.
        self.used = {key: until for key, until in self.used.items() if until > now}
        rid = reservation["reservation_id"]
        key = UUID(rid)
        if key in self.used:
            raise Rejected(409, "RESERVATION_REPLAY")
        self.used[key] = expiry
        trace = []

        def read_evidence(field):
            start = monotonic()
            value = snap[field]
            trace.append({"tool_name": "get_" + field, "status": "SUCCESS",
                          "result_sha256": digest(value), "duration_ms": int((monotonic() - start) * 1000)})
            return value

        usage = {"usage_complete": False, "settlement": None}
        try:
            try:
                if self.gemini:
                    session = worker_gemini(self.gemini, deadline)
                elif self.mock_adapter == "GEMINI":
                    session = mock_gemini(scripted_transport(self.script))
                else:
                    session = nullcontext(MockProvider(self.script))
                with session as adapter:
                    provider = ProviderAttempt(adapter, grant, deadline,
                                              profile["parameters"]["max_output_tokens"])
                    output, repairs = score_run("OFFICIAL", snap, provider, self.folder,
                                                repair_limit=grant["repair_rounds"], evidence_reader=read_evidence,
                                                registry=self.registry)
            except (KeyError, ValueError, TypeError) as exc:
                if str(exc) == "SAFETY_REVIEW_REQUIRED":
                    raise Rejected(422, "SAFETY_REVIEW_REQUIRED") from None
                code = "VALIDATION_EXHAUSTED" if str(exc).startswith("VALIDATION_EXHAUSTED") else "INVALID_EVIDENCE"
                raise Rejected(422, code) from None
            except OSError:
                raise Rejected(503, "SCHEMA_UNAVAILABLE") from None
            validation = {"status": "PASSED", "tool_coverage": len(trace), "tool_trace": trace,
                          "validator_version": snap["model_profile"]["validator_version"],
                          "repair_rounds_used": repairs, "error_codes": provider.repairs,
                          "first_pass_status": "FAILED" if repairs else "PASSED"}
            data = {"schema_version": payload["schema_version"], "mode": "OFFICIAL",
                    "experiment_method": None, "binding": binding, "reservation_id": rid,
                    "assessment": output, "validation": validation, "usage": usage}
            response = {"success": True, "data": data}
            self.check("ai_assessment_response", response)
            provider.check_time()
            return response
        except Rejected as exc:
            exc.attempt = {"binding": binding, "reservation_id": rid, **usage}
            raise
