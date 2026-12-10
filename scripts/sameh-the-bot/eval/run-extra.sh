#!/bin/bash
# Robustness, ablation and budget runs on deals 6000-6099 (never used for tuning). LLM off.
B=/c/Users/Sameh/sameh-target/debug/examples/sameh_the_bot.exe; E=scripts/sameh-the-bot/eval
export SAMEH_RECORD=0 SAMEH_LLM=off SAMEH_THREADS=12 SAMEH_OFFSET=6000 SAMEH_GAMES=100
cmp(){ echo "### $1"; SAMEH_COMPARE=$E/$2.tsv,$E/$3.tsv $B; }
SAMEH_POLICY=playbook SAMEH_OUT=$E/x-expert-playbook.tsv $B >/dev/null
SAMEH_OUT=$E/x-expert-search.tsv $B >/dev/null; cmp "opponents Expert" x-expert-playbook x-expert-search
SAMEH_OPP=playbook SAMEH_POLICY=playbook SAMEH_OUT=$E/x-pbopp-playbook.tsv $B >/dev/null
SAMEH_OPP=playbook SAMEH_OUT=$E/x-pbopp-search.tsv $B >/dev/null; cmp "opponents 3x playbook-v1" x-pbopp-playbook x-pbopp-search
SAMEH_OPP=noisy SAMEH_POLICY=playbook SAMEH_OUT=$E/x-noisy-playbook.tsv $B >/dev/null
SAMEH_OPP=noisy SAMEH_OUT=$E/x-noisy-search.tsv $B >/dev/null; cmp "opponents noisy Expert (15% random plays, 25% estimate +-1)" x-noisy-playbook x-noisy-search
SAMEH_PHASES=dash,auction,confirm,estimate SAMEH_OUT=$E/x-abl-bidonly.tsv $B >/dev/null; cmp "ABLATION search for bids/estimates only, playbook card play (vs playbook)" x-expert-playbook x-abl-bidonly
SAMEH_PHASES=play SAMEH_OUT=$E/x-abl-playonly.tsv $B >/dev/null; cmp "ABLATION search for card play only, playbook bids/estimates (vs playbook)" x-expert-playbook x-abl-playonly
SAMEH_PHASES=estimate SAMEH_OUT=$E/x-abl-estonly.tsv $B >/dev/null; cmp "ABLATION search for estimates only" x-expert-playbook x-abl-estonly
SAMEH_PHASES=dash,auction,confirm SAMEH_OUT=$E/x-abl-auctiononly.tsv $B >/dev/null; cmp "ABLATION search for dash/auction/confirm only" x-expert-playbook x-abl-auctiononly
for b in 0.25 0.0625; do SAMEH_BUDGET=$b SAMEH_OUT=$E/x-budget-$b.tsv $B >/dev/null; cmp "BUDGET $b" x-expert-playbook x-budget-$b; done
echo "### budget vs full"; SAMEH_COMPARE=$E/x-expert-search.tsv,$E/x-budget-0.25.tsv $B | tail -1; SAMEH_COMPARE=$E/x-expert-search.tsv,$E/x-budget-0.0625.tsv $B | tail -1
# timing, single thread, 10 games, per budget
for b in 1 0.25 0.0625; do echo "### TIMING budget $b"; SAMEH_THREADS=1 SAMEH_GAMES=10 SAMEH_OFFSET=6000 SAMEH_TIMING=1 SAMEH_BUDGET=$b $B | grep -A8 "decision time"; done
