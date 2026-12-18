import unittest
from doctor import inspect_input, reset_input

class InputTest(unittest.TestCase):
    def test_report_and_repair_are_limited_to_player_one(self):
        cfg = (b'input_player1_a_btn = "2"\r\ninput_player2_a_btn = "4"\r\n'
               b'input_autodetect_enable = "true"\r\ninput_joypad_driver = "xinput"\r\n'
               b'webdav_password = "example"\r\n')
        self.assertEqual(inspect_input(cfg), dict(xinput=True, autodetect=True, overrides=1))
        clean = reset_input(cfg)
        self.assertEqual(clean, cfg.replace(b'"2"', b'"nul"'))
        self.assertEqual(reset_input(clean), clean)

    def test_ambiguous_and_incomplete_configs_are_rejected(self):
        for cfg in [b'', b'input_player1_x_btn = "2"\n'*2]:
            with self.assertRaises(ValueError):
                reset_input(cfg)
