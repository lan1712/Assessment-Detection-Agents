"""Read-only diagnostics for the newest synthetic Web58 assignment. No source in logs."""
from hashlib import sha256

def session_sql(samples):
    queries = []
    for lang, data in samples.items():
        if lang not in ('python', 'cpp') or data['language'] != lang:
            raise ValueError("Unexpected sample language")
        query = check_sql(data, lang).rstrip(';')
        queries.append(f"SELECT '{lang}' AS sample_language, checks.* FROM ({query}) AS checks")
    return ' UNION ALL '.join(queries) + ';'

def check_sql(data, lang=None):
    def match(column, value):
        digest = sha256(value.encode('utf8')).hexdigest()
        return f"SHA2({column},256)='{digest}'"
    criteria = data['rubric']['criteria']
    tests = []
    for c in criteria:
        fields = [match('c.'+k,c[k]) for k in ('criterion_key','label','description','max_score')]
        tests.append(f"(c.ordinal={int(c['ordinal'])} AND " + ' AND '.join(fields) + ')')
    rubric = ' FROM rubrics r JOIN rubric_criteria c ON c.rubric_id=r.id WHERE r.assignment_id=a.id'
    return f"""SELECT
    CASE WHEN {match('a.language',data['language'])} THEN 'OK' ELSE 'MISMATCH' END AS language_check,
    CASE WHEN {match('a.statement',data['problem_statement'])} THEN 'OK' ELSE 'MISMATCH' END AS statement_check,
    CASE WHEN (SELECT COUNT(*){rubric})={len(criteria)}
        AND (SELECT COUNT(*){rubric} AND ({' OR '.join(tests)}))={len(criteria)}
        THEN 'OK' ELSE 'MISMATCH' END AS rubric_check,
    CASE WHEN NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id=a.id) THEN 'WAIT'
        WHEN EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id=a.id AND NOT
        ({match('s.language',data['language'])} AND {match('s.source_code',data['source_code'])}))
        THEN 'MISMATCH' ELSE 'OK' END AS source_check,
    CASE WHEN NOT EXISTS (SELECT 1 FROM scan_batches b WHERE b.assignment_id=a.id) THEN 'WAIT'
        WHEN EXISTS (SELECT 1 FROM scan_batches b WHERE b.assignment_id=a.id AND
        {match('b.provider_profile_sha256',data['similarity_evidence']['provider_profile_sha256'])})
        THEN 'OK' ELSE 'MISMATCH' END AS profile_check
    FROM assignments a {"WHERE "+match('a.language',lang) if lang else ''}
    ORDER BY a.created_at DESC, a.id DESC LIMIT 1;"""
