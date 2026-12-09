import sys

path = sys.argv[1]
s = open(path).read()

# The four leaf lambdas in String::WriteToFlat each copy `length` characters
# from a leaf whose own length may be smaller than the tree's cached length.
# In release builds only DCHECKs guard this, so a corrupted ConsString length
# turns into an out-of-bounds read of the leaf backing store.
anchors = [
    '"StringWriteToFlatSeqOneByteString");',
    '"StringWriteToFlatSeqTwoByteString");',
    '"StringWriteToFlatExternalOneByteString");',
    '"StringWriteToFlatExternalTwoByteString");',
]

for a in anchors:
    assert a in s, 'anchor missing: ' + a
    assert s.count(a) == 1, 'anchor not unique: ' + a
    s = s.replace(a, a + '\n              SBXCHECK_LE(length, str->length());')

open(path, 'w').write(s)
print('added WriteToFlat leaf bounds checks:', len(anchors))
