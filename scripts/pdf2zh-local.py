"""Run pdf2zh 1.9.11 with an already installed Argos en→zh model.

The upstream Argos adapter currently imports a misspelled module and
downloads the model index/package on every run. Patch that adapter in memory
so document translation stays local and works without repeated downloads.
"""

import importlib
import json
import sys
from contextlib import nullcontext

import argostranslate.translate
from pdf2zh import translator
from pdf2zh.pdf2zh import main

pdf2zh_cli = importlib.import_module("pdf2zh.pdf2zh")


def offline_argos_init(self, lang_in, lang_out, model, ignore_cache=False, **_kwargs):
    translator.BaseTranslator.__init__(self, lang_in, lang_out, model, ignore_cache)
    self.lang_in = self.lang_map.get(lang_in.lower(), lang_in)
    self.lang_out = self.lang_map.get(lang_out.lower(), lang_out)
    languages = {language.code: language for language in argostranslate.translate.get_installed_languages()}
    source = languages.get(self.lang_in)
    target = languages.get(self.lang_out)
    if source is None or target is None or source.get_translation(target) is None:
        raise RuntimeError("Argos en→zh model is missing; run sh scripts/setup-pdf-translator.sh")


def offline_argos_translate(self, text, ignore_cache=False):
    languages = {language.code: language for language in argostranslate.translate.get_installed_languages()}
    return languages[self.lang_in].get_translation(languages[self.lang_out]).translate(text)


translator.ArgosTranslator.__init__ = offline_argos_init
translator.ArgosTranslator.translate = offline_argos_translate


def paperly_progress_handler(_config):
    last_progress = [-1, ""]

    def handle(event):
        if event.get("type") != "progress_update":
            return
        progress = int(event.get("overall_progress", 0))
        stage = str(event.get("stage", ""))
        if (progress, stage) == tuple(last_progress):
            return
        last_progress[:] = [progress, stage]
        payload = {
            "progress": progress,
            "stage": stage,
            "current": event.get("stage_current"),
            "total": event.get("stage_total"),
        }
        print("PAPERLY_PROGRESS:" + json.dumps(payload), file=sys.stderr, flush=True)

    return nullcontext(), handle


pdf2zh_cli.create_progress_handler = paperly_progress_handler

if __name__ == "__main__":
    sys.exit(main())
