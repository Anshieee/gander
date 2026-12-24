# Does anything in a Mach-O file stay unexplained?

`python3 -I spikes/macho-coverage/coverage.py` walks macOS system binaries and counts the
bytes that no header, section or load command points to. Result: 3617 images, 1.29 GB,
and 94.6 MB not pointed to, all of them zero.

It only shows that every nonzero byte has an owner. It does not show that we can decode it.
