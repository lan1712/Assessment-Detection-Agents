from pathlib import Path
import json, unittest, sqlite3, hashlib
from sample_check58 import check_sql, session_sql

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
            other='cpp' if lang=='python' else 'python'
            samples={lang:data,other:json.loads(Path(__file__).with_name(f'sample58-{other}.json').read_text(encoding='utf8'))}
            sql=session_sql(samples)
            self.assertEqual(db.execute(sql).fetchall(),[(lang,)+('OK',)*5])
            db.execute('insert into assignments values(2,?,?,2)',(samples[other]['problem_statement'],other))
            db.execute('insert into submissions values(2,?,?)',(other,data['source_code']))
            self.assertEqual(db.execute(sql).fetchall(),[(lang,)+('OK',)*5,
                (other,'OK','OK','MISMATCH','MISMATCH','WAIT')])
            db.execute('update submissions set source_code=? where assignment_id=2',(samples[other]['source_code'],))
            db.executescript("""insert into rubrics values(2,2);
                insert into rubric_criteria select 2,ordinal,criterion_key,label,description,max_score from rubric_criteria where rubric_id=1;
                insert into scan_batches select 2,provider_profile_sha256 from scan_batches where assignment_id=1;""")
            self.assertEqual(db.execute(sql).fetchall(),[(lang,)+('OK',)*5,(other,)+('OK',)*5])
            db.execute('delete from assignments where id=2')
            db.executescript("""update assignments set statement='other',language='other';
            update rubric_criteria set label='Style' where ordinal=2;
            insert into submissions values(1,'python','other');
            update scan_batches set provider_profile_sha256='other';""")
            self.assertEqual(check(),('MISMATCH',)*5)
            db.close()
if __name__=='__main__': unittest.main()
