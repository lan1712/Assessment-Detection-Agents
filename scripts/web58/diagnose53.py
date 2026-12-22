"""Local #53 diagnostics. Use only endpoint labels, status codes and exception classes."""
import os,sys,json
from contextlib import contextmanager
from pathlib import Path
from time import monotonic,sleep
import httpx
sys.path.insert(0,str(Path.cwd()))
from src.providers.gemini_worker import GeminiDemo,verify_free_project,worker_gemini
from src.assessment import runtime

class Trace:
    def __init__(self,client):
        self.stage='VERIFY'
        self.reply=None
        client.event_hooks['request'].append(self.sent)
        client.event_hooks['response'].append(self.received)
    def sent(self,request):
        self.stage={'cloudbilling.googleapis.com':'BILLING','apikeys.googleapis.com':'KEY',
                    'generativelanguage.googleapis.com':'MODEL'}.get(request.url.host,'UNKNOWN')
        self.reply=None
    def received(self,response):
        self.reply=response
    def reason(self,exc):
        cause=exc
        while cause is not None:
            if isinstance(cause,httpx.TimeoutException):return self.stage+'_TIMEOUT'
            if isinstance(cause,httpx.HTTPError):return self.stage+'_NETWORK'
            if isinstance(cause,json.JSONDecodeError):return self.stage+'_INVALID_JSON'
            cause=cause.__context__
        if self.reply is None:return self.stage+'_REQUEST_FAILED'
        if self.reply.status_code!=200:return self.stage+'_HTTP_'+str(self.reply.status_code)
        try:
            body=self.reply.json()
        except (ValueError,httpx.HTTPError):
            return self.stage+'_INVALID_JSON'
        if not isinstance(body,dict):return self.stage+'_INVALID_JSON'
        if self.stage=='BILLING':
            if not isinstance(body.get('billingEnabled'),bool):return 'BILLING_INVALID_RESPONSE'
            return 'BILLING_NOT_DISABLED'
        if self.stage=='KEY':
            return 'KEY_MISMATCH' if isinstance(body.get('keyString'),str) else 'KEY_INVALID_RESPONSE'
        return 'VERIFY_FAILED'

class VerificationClient:
    """Allow one timeout retry on each verification GET, within the original deadline."""
    def __init__(self,client,deadline):
        self.client=client
        self.deadline=deadline

    def get(self,url,**kwargs):
        host=httpx.URL(url).host
        stage={'cloudbilling.googleapis.com':'BILLING','apikeys.googleapis.com':'KEY'}.get(host)
        if not stage:
            return self.client.get(url,**kwargs)
        for attempt,limit in enumerate((8,12)):
            remaining=self.deadline-monotonic()
            if remaining<=0:
                raise ValueError("DEADLINE_EXCEEDED")
            kwargs["timeout"]=min(limit,remaining)
            try:
                return self.client.get(url,**kwargs)
            except httpx.TimeoutException as exc:
                if attempt or self.deadline-monotonic()<2:
                    raise
                print("VERIFY |",stage,type(exc).__name__,"| retry 1/1",flush=True)
                sleep(0.75)

    def post(self,*args,**kwargs):
        return self.client.post(*args,**kwargs)


def check(client,config):
    trace=Trace(client)
    try:
        deadline=monotonic()+45
        verify_free_project(VerificationClient(client,deadline),config,deadline)
    except ValueError as exc:
        print('VERIFY |',trace.reason(exc),flush=True)
        return False
    print('VERIFY | OK | Billing disabled, key matched',flush=True)
    return True

@contextmanager
def observed_session(config,deadline):
    with worker_gemini(config,deadline) as adapter:
        trace=Trace(adapter.client)
        adapter.client=VerificationClient(adapter.client,deadline)
        try:
            yield adapter
        except runtime.Rejected as exc:
            if exc.code=='FREE_TIER_UNVERIFIED':
                print('VERIFY |',trace.reason(exc),flush=True)
            raise

if __name__=='__main__':
    assert os.environ.get('AI_HARNESS_MODE')=='GEMINI'
    config=GeminiDemo.from_env()
    with httpx.Client(trust_env=False,follow_redirects=False) as client:
        if not check(client,config):sys.exit(2)
    if sys.argv[1:]==['--check-only']:sys.exit(0)
    if sys.argv[1:]!=['--serve']:sys.exit(3)
    runtime.worker_gemini=observed_session
    import uvicorn
    uvicorn.run('src.main:create_app',factory=True,host='127.0.0.1',port=int(os.environ['PORT53']),access_log=False,log_level='warning')
