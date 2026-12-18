from pathlib import Path
import json,sys,hashlib,unittest
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base.parent.parent/'services/ai-harness'))
from src.providers.gemini_worker import sample_digest
class Checks(unittest.TestCase):
    def test_inputs(self):
        for lang in ['python','cpp']:
            data=json.loads((base/f'sample58-{lang}.json').read_text(encoding='utf8'))
            self.assertEqual(data['language'],lang)
            self.assertGreaterEqual(len(data['source_code'].splitlines()),34)
            self.assertIn('left + right', '\n'.join(data['source_code'].splitlines()[11:34]))
            self.assertIn(sample_digest(data),(base/'Web58.ps1').read_text(encoding='utf8'))
            self.assertEqual(sum(float(c['max_score']) for c in data['rubric']['criteria']),10)
if __name__=='__main__':unittest.main()
