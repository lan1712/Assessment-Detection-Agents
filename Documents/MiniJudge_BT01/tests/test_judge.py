import unittest
from judge import parse_meta, verdict, score

class JudgeTests(unittest.TestCase):
    def test_meta(self):
        self.assertEqual(parse_meta('time:0.004\nmessage:a:b\nexitcode:0\n')['message'], 'a:b')
    def test_ac(self):
        self.assertEqual(verdict(0, {'exitcode':'0'}, '4\n', '4'), 'AC')
    def test_prompt_is_wrong(self):
        self.assertEqual(verdict(0, {'exitcode':'0'}, 'Enter: 4', '4'), 'WA')
    def test_timeout(self):
        self.assertEqual(verdict(1, {'status':'TO'}, '', '4'), 'TLE')
    def test_oom(self):
        self.assertEqual(verdict(1, {'status':'SG','cg-oom-killed':'1'}, '', '4'), 'MLE')
    def test_signal(self):
        self.assertEqual(verdict(1, {'status':'SG'}, '', '4'), 'RE')
    def test_internal(self):
        self.assertEqual(verdict(2, {'status':'XX'}, '', '4'), 'IE')
    def test_missing_meta(self):
        self.assertEqual(verdict(0, {}, '4', '4'), 'IE')
    def test_score(self):
        self.assertEqual(score(['AC','WA','AC','TLE','AC']), 3)
        self.assertIsNone(score(['AC','IE']))
    def test_ce(self):
        self.assertEqual(verdict(1, {'status':'RE','exitcode':'1'}, '', '', compile=True), 'CE')
    def test_compile_timeout(self):
        self.assertEqual(verdict(1, {'status':'TO'}, '', '', compile=True), 'CE')
