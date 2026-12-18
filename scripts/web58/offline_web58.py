import os,httpx,json,uvicorn,sys
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
assert os.environ['GEMINI_API_KEY']=='synthetic-key'
replies=json.loads(Path('tests/fixtures/scoring/scripts.json').read_text(encoding='utf8'))['OFFICIAL']
viva=json.loads(Path('tests/fixtures/viva/high_risk_sum.json').read_text(encoding='utf8').replace('line 2','line 15'))['questions']
for row in viva: row['evidence_lines']=[dict(from_line=15,to_line=15)]
replies.append(dict(candidate=viva))
def intercept(self,req):
    host=req.url.host
    if host=='cloudbilling.googleapis.com':return httpx.Response(200,json={'billingEnabled':False,'billingAccountName':''})
    if host=='apikeys.googleapis.com':return httpx.Response(200,json={'keyString':'synthetic-key'})
    assert host=='generativelanguage.googleapis.com'
    prompt=json.loads(json.loads(req.content)['contents'][0]['parts'][0]['text'])
    index=['criterion_candidate','feedback_candidate','viva_questions'].index(prompt['response_kind'])
    return httpx.Response(200,json={'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':json.dumps(replies[index]['candidate'])}]}}]})
httpx.HTTPTransport.handle_request=intercept
uvicorn.run('src.main:create_app',factory=True,host='127.0.0.1',port=int(os.environ['PORT53']),access_log=False)
