"""Synthetic, offline tests. No Vault paths or access credentials are needed."""
import copy
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
BUILDER = ROOT / 'skills/knowledge-wiki-builder/scripts/build_readable_wiki.py'
spec = importlib.util.spec_from_file_location('builder', BUILDER)
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


def record(key, kind, title, body):
    aid = 'art_' + key
    return dict(key=key, artifact_type=kind, artifact_id=aid, title=title,
                content=body, version=1, content_hash='fixture',
                revision_path=f'99_System/artifact-revisions/{aid}/v0001.json',
                content_path=None, content_truncated=False, source_ids=[])


class ReadableWiki(unittest.TestCase):
    def setUp(self):
        self.data = dict(records=[
            record('home', 'knowledge_context', '知识主页', '# 首页'),
            record('topic', 'knowledge_context', '阅读习惯', '# 阅读习惯\n[[art_item]]'),
            record('item', 'knowledge_item', '如何做笔记', '# 如何做笔记\n[[art_source]]'),
            record('source', 'thinking_dossier', '阅读讨论', '# 阅读讨论\n测试记录')],
            topic_groups=[dict(topic='art_topic', dossier='art_source', items=['art_item'])])

    def test_revision_only_and_canvas(self):
        plan = builder.make_plan(self.data)
        self.assertEqual(len(plan['pages']), 4)
        self.assertTrue(plan['canvas']['path'].endswith('知识导航图.canvas'))
        self.assertEqual(len(plan['edges']), 8)
        for page in plan['pages']:
            m = plan['mapping'][page['artifact_id']]
            self.assertTrue(m['source_path'].endswith('v0001.json'))
            self.assertNotIn('art_', page['path'])
            self.assertEqual(m['projection_sha256'], builder.digest(page['content']))

    def test_reject_truncation(self):
        self.data['records'][1]['content_truncated'] = True
        with self.assertRaises(ValueError):
            builder.make_plan(self.data)

    def test_reject_escape(self):
        self.data['existing_map'] = {'art_topic': {'path': '03_Knowledge/Wiki/../错误.md'}}
        with self.assertRaises(ValueError):
            builder.make_plan(self.data)

    def test_unknown_target(self):
        self.data['records'][1]['content'] += '[[art_unknown]]'
        with self.assertRaises(ValueError):
            builder.make_plan(self.data)

    def test_stable_path(self):
        data = copy.deepcopy(self.data)
        prior = builder.make_plan(data)['mapping']
        data['existing_map'] = prior
        data['records'][1]['title'] = '新标题'
        self.assertEqual(builder.make_plan(data)['mapping']['art_topic']['path'],
                         prior['art_topic']['path'])


if __name__ == '__main__':
    unittest.main()
