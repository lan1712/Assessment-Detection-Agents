"""Explicit synthetic Worker demo. The private toolkit and Worker IDs stay local."""
from contextlib import contextmanager
from dataclasses import dataclass, field
from hashlib import sha256
from hmac import compare_digest
import json
import os
import re
from time import monotonic

import httpx

from .gemini import GeminiProvider, MODEL


def sample_digest(snapshot):
    """Bind the reviewed exercise and mock similarity profile, excluding per-run IDs."""
    material = {key: snapshot[key] for key in ("language", "source_code", "problem_statement")}
    material["criteria"] = snapshot["rubric"]["criteria"]
    material["similarity_profile"] = snapshot["similarity_evidence"]["provider_profile_sha256"]
    encoded = json.dumps(material, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return sha256(encoded.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class GeminiDemo:
    project: str
    key_id: str
    key: str = field(repr=False)
    token: str = field(repr=False)
    approved: frozenset[str]

    @classmethod
    def from_env(cls):
        if os.getenv("GEMINI_MODEL", MODEL) != MODEL:
            raise ValueError("GEMINI_MODEL_NOT_APPROVED")
        return cls(os.getenv("GEMINI_PROJECT_NUMBER", ""), os.getenv("GEMINI_KEY_ID", ""),
                   os.getenv("GEMINI_API_KEY", ""), os.getenv("GEMINI_VERIFY_TOKEN", ""),
                   frozenset(os.getenv("AI_HARNESS_SYNTHETIC_SHA256", "").split(",")))

    def __post_init__(self):
        if (not re.fullmatch(r"[0-9]{1,20}", self.project)
                or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", self.key_id)
                or not all(re.fullmatch(r"[!-~]+", secret) for secret in (self.key, self.token))
                or not self.approved or not all(re.fullmatch(r"[0-9a-f]{64}", h) for h in self.approved)):
            raise ValueError("GEMINI_DEMO_CONFIG_REQUIRED")


def verify_free_project(client, config, deadline):
    # Check the exact key against the project. Never put a key or bearer token in a URL.
    def read(url):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise ValueError("DEADLINE_EXCEEDED")
        response = client.get(url, headers={"Authorization": "Bearer " + config.token},
                              timeout=min(5, remaining), follow_redirects=False)
        if response.status_code != 200:
            raise ValueError("FREE_TIER_UNVERIFIED")
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("FREE_TIER_UNVERIFIED")
        return data

    project = f"projects/{config.project}"
    try:
        billing = read(f"https://cloudbilling.googleapis.com/v1/{project}/billingInfo")
        if billing.get("billingEnabled") is not False or billing.get("billingAccountName", "") != "":
            raise ValueError("FREE_TIER_UNVERIFIED")
        resource = f"{project}/locations/global/keys/{config.key_id}"
        key = read(f"https://apikeys.googleapis.com/v2/{resource}/keyString").get("keyString")
        if not isinstance(key, str) or not compare_digest(key, config.key):
            raise ValueError("FREE_TIER_UNVERIFIED")
    except (httpx.HTTPError, TypeError, ValueError) as exc:
        if str(exc) == "DEADLINE_EXCEEDED":
            raise
        raise ValueError("FREE_TIER_UNVERIFIED") from None


def demo_request(request):
    envelope = json.loads(request)
    prompt = json.loads(envelope["prompt"])
    kind = envelope["response_kind"]
    if kind == "viva_questions":
        clean = {"instructions": "Ask 2-3 distinct questions about the supplied lines with lecturer answers.",
                 "task": "Use only these one-based lines as evidence.", "matched_source": prompt["matched_source"]}
    elif kind == "feedback_candidate":
        clean = {"instructions": "Give brief actionable student feedback. No marks, questions, answers or code.",
                 "data": {k: prompt["data"][k] for k in ("problem", "source")}}
    elif kind == "criterion_candidate":
        tools = prompt["tool_results"]
        clean = {"instructions": "Grade only the target rubric criterion. Cite applicable evidence.",
                 "data": prompt["data"], "tool_results": {
                     "sandbox": {k: tools["get_sandbox_evidence"][k] for k in ("passed_count", "total_count")},
                     "static": {key: tools["get_static_evidence"]["metrics"][key]
                                for key in ("loc", "function_count", "max_loop_depth")},
                     "similarity": {"risk_level": tools["get_similarity_evidence"]["risk_level"]},
                 }}
    else:
        raise ValueError("UNSUPPORTED_COMPONENT")
    envelope["prompt"] = json.dumps(clean, ensure_ascii=False)
    return json.dumps(envelope, ensure_ascii=False)


class WorkerGemini(GeminiProvider):
    def __init__(self, client, config, deadline):
        super().__init__(client, MODEL, config.key)
        self.config = config
        self.deadline = deadline

    def generate(self, request, *, output_limit):
        clean = demo_request(request)
        verify_free_project(self.client, self.config, self.deadline)
        remaining = self.deadline - monotonic()
        if remaining <= 0:
            raise ValueError("DEADLINE_EXCEEDED")
        return super().generate(clean, output_limit=output_limit, timeout=min(45, remaining))


@contextmanager
def worker_gemini(config, deadline):
    with httpx.Client(trust_env=False, follow_redirects=False) as client:
        yield WorkerGemini(client, config, deadline)
