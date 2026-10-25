import copy
import json
from pathlib import Path
import unittest
from entrypoint import (CELL_TABLE, accuracy_ppm, build_envelope, canonical_json, normalize_label,
                        parse_arguments, parse_label, select_subset, validate_binding)
from generate_fixture import fixture


class CanaryTest(unittest.TestCase):
    def setUp(self):
        self.envelope = json.loads(fixture())
        self.binding = {key: value for key, value in self.envelope.items() if key != "outputs"}

    def test_subset_is_seeded_same_for_both_cells_and_does_not_mutate(self):
        rows = list(range(10))
        self.assertEqual(select_subset(rows, 5), [7, 3, 2, 8, 5])
        self.assertEqual(select_subset(rows, 5), select_subset(rows, 7)[:5])
        self.assertEqual(rows, list(range(10)))
        for count in (0, 11):
            with self.assertRaises(ValueError):
                select_subset(rows, count)

    def test_labels(self):
        for text, expected in [(' "WORLD." ', 0), ('sports\n', 1), ('BUSINESS', 2), ('Ｓｃｉ/Ｔｅｃｈ', 3)]:
            self.assertEqual(parse_label(text), expected)
        for text in ('Technology', 'World news', 'Label: Sports', 'Sci Tech', '', 'Sports because...'):
            self.assertIsNone(parse_label(text))
        self.assertEqual(normalize_label('  Sci/Tech!\n'), 'sci/tech')

    def test_ppm_integer_arithmetic(self):
        self.assertEqual(accuracy_ppm(750, 1000), 750000)
        self.assertEqual(accuracy_ppm(1, 3), 333333)
        self.assertEqual(accuracy_ppm(0, 1000), 0)
        self.assertEqual(accuracy_ppm(1000, 1000), 1000000)
        for args in ((1, 0), (-1, 10), (11, 10), (True, 1)):
            with self.assertRaises(ValueError):
                accuracy_ppm(*args)

    def test_binding_failures(self):
        for key, value in [('result_envelope_schema', 'bad'), ('parser_profile_version', 'bad'),
                           ('parser_profile_hash', 'sha256:' + '0' * 64), ('cell_key', 'lora-r8'),
                           ('training_task_spec_hash', 'bad'), ('run_id', ''), ('outputs', {})]:
            candidate = {**self.binding, key: value}
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_binding(candidate, 'base-zero-shot')
        candidate = copy.copy(self.binding)
        del candidate['run_id']
        with self.assertRaises(ValueError):
            validate_binding(candidate, 'base-zero-shot')
        with self.assertRaises(ValueError):
            validate_binding([], 'base-zero-shot')

    def test_canonical_bytes_and_current_fixture(self):
        self.assertEqual(canonical_json({'z': '世界', 'a': [1000, True, None]}).encode(),
                         '{"a":[1000,true,null],"z":"世界"}'.encode())
        self.assertEqual(Path(__file__).with_name('result.fixture.json').read_bytes(), fixture())
        self.assertFalse(fixture().endswith(b'\n'))

    def test_envelope_shape_and_smoke(self):
        observation = self.envelope['outputs']['scientific_result']['observations'][0]
        self.assertEqual(observation, {
            'observation_key': 'ag_news_test_exact_match_accuracy_ppm', 'metric_key': 'exact_match_accuracy_ppm',
            'split_key': 'test', 'value': 750000, 'value_type': 'number', 'unit': 'ppm',
            'statistic': {'kind': 'proportion', 'sample_size': 1000},
            'uncertainty': {'kind': 'none', 'reason': 'not_required_by_protocol'},
        })
        self.assertEqual(self.envelope['outputs']['scientific_result']['artifacts'], [])
        self.assertEqual(set(CELL_TABLE), {'base-zero-shot', 'lora-r8'})
        with self.assertRaises(ValueError):
            build_envelope(self.binding, cell_key='base-zero-shot', correct=1, test_rows=2)
        smoke = build_envelope(self.binding, cell_key='base-zero-shot', correct=1, train_rows=2, test_rows=2, smoke=True)
        self.assertTrue(smoke['outputs']['audit']['smoke'])
        self.assertEqual(smoke['outputs']['scientific_result']['observations'][0]['value'], 500000)
        args = parse_arguments(['--cell-key=base-zero-shot', '--local-smoke', '--model-dir=/tmp/tiny', '--train-rows=2', '--test-rows=2'])
        self.assertTrue(args.local_smoke)


if __name__ == '__main__':
    unittest.main()
