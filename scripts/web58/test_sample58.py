from pathlib import Path
import json, unittest, sqlite3, hashlib
from sample_check58 import check_sql

class CheckWeb(unittest.TestCase):
    def test_fields(self):
        for lang in ('python','cpp'):
            data=json.loads(Path(__file__).with_name(f'sample58-{lang}.json').read_text(encoding='utf8'))
            db=sqlite3.connect(':memory:')
            db.create_function('SHA2',2,lambda s,n:hashlib.sha256(s.encode()).hexdigest())
            db.executescript("""create table assignments(id,statement,language,created_at);
            create table rubrics(id,assignment_id);
            create table rubric_criteria(rubric_id,ordinal,criterion_key,label,description,max_score);
            create table scan_batches(assignment_id,provider_profile_sha256);
            create table submissions(assignment_id,language,source_code);
            insert into rubrics values(1,1);""")
            db.execute('insert into assignments values(1,?,?,1)',(data['problem_statement'],lang))
            for c in data['rubric']['criteria']:
                db.execute('insert into rubric_criteria values(1,:ordinal,:criterion_key,:label,:description,:max_score)',c)
            def check():return db.execute(check_sql(data)).fetchone()
            self.assertEqual(check(),('OK','OK','OK','WAIT','WAIT'))
            db.execute('insert into submissions values(1,?,?)',(lang,data['source_code']))
            db.execute('insert into scan_batches values(1,?)',(data['similarity_evidence']['provider_profile_sha256'],))
            self.assertEqual(check(),('OK',)*5)
            db.executescript("""update assignments set statement='other',language='other';
            update rubric_criteria set label='Style' where ordinal=2;
            insert into submissions values(1,'python','other');
            update scan_batches set provider_profile_sha256='other';""")
            self.assertEqual(check(),('MISMATCH',)*5)
            db.close()
if __name__=='__main__': unittest.main()
