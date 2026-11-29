#!/usr/bin/env python3
"""identify_fw.py FLASH.bin [...] [--known DIR]: which pin map a motor_controller firmware image uses (read-only).

Looks for the head's STEP pin tables (HeadAxisPins: GPIO port base + pin mask, little endian) and the encoder
timer bases. PCB V1 (first board): PAN/TILT STEP on GPIOA pin 8/9, right encoder on TIM8 (0x40013400).
PCB V2: PAN/TILT STEP on GPIOC pin 4/6, right encoder on TIM1 (0x40012C00). Built and checked 29/11/2026 against
fw-pcb-v2_9316c6b5 (V2) and main_61b1009a (V1). A dump read back with ST-Link (scripts/sao_luu.bat, or
STM32CubeProgrammer: Read, 0x08000000, 128 KB) works too; trailing 0xFF is ignored. --known DIR: also name the
exact build when the image equals one of the .bin files under DIR (one level of subfolders).
Builds from different toolchains (STM32CubeIDE, CI, arm-none-eabi-gcc) never match byte for byte; the pin map
check does not depend on that."""
import glob, hashlib, os, struct, sys

def le(v, n=4): return struct.pack('<I', v)[:n]
GPIOA, GPIOC = 0x48000000, 0x48000800
PATTERNS = {
    'V1 head STEP PAN=PA8':  le(GPIOA) + le(0x0100, 2),
    'V1 head STEP TILT=PA9': le(GPIOA) + le(0x0200, 2),
    'V2 head STEP PAN=PC4':  le(GPIOC) + le(0x0010, 2),
    'V2 head STEP TILT=PC6': le(GPIOC) + le(0x0040, 2),
}
# the builds kept beside this script: an exact match names the commit (a dump is the image + 0xFF up to 128 KB)
args, known_dir = sys.argv[1:], None
if '--known' in args:
    i = args.index('--known')
    known_dir, args = args[i + 1], args[:i] + args[i + 2:]
KNOWN = {}
for b in glob.glob(os.path.join(known_dir, '*', '*.bin')) + glob.glob(os.path.join(known_dir, '*.bin')) if known_dir else []:
    KNOWN[hashlib.sha256(open(b, 'rb').read().rstrip(b'\xff')).hexdigest()] = os.path.relpath(b, known_dir)
for path in args:
    data = open(path, 'rb').read().rstrip(b'\xff')
    digest = hashlib.sha256(data).hexdigest()
    print(f'== {path}: {len(data)} bytes, sha256 {digest[:16]}')
    if known_dir:
        print('   exact match: ' + (KNOWN[digest] if digest in KNOWN else 'none of the builds in ' + known_dir))
    if len(data) < 1024 or data[:4] == b'\x00' * 4:
        print('   => not a firmware image (empty, or read-out protection returned zeros)')
        continue
    hits = {k: data.count(v) for k, v in PATTERNS.items()}
    for k, n in hits.items():
        print(f'   {k:24s} {n}')
    print(f'   literal TIM8 0x40013400: {data.count(le(0x40013400))}, TIM1 0x40012C00: {data.count(le(0x40012C00))}')
    v1, v2 = hits['V1 head STEP PAN=PA8'] and hits['V1 head STEP TILT=PA9'], hits['V2 head STEP PAN=PC4'] and hits['V2 head STEP TILT=PC6']
    print('   => ' + ('PCB V2 pin map' if v2 and not v1 else 'PCB V1 (first board) pin map' if v1 and not v2 else
                     'unclear: no head STEP table found (older firmware without the head, or another build)'))
