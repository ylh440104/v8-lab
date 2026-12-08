import sys

path = sys.argv[1]
s = open(path).read()

old_storage = '  using Storage = std::unique_ptr<CharT[], ExternalStringsCage::Deleter<CharT>>;'
new_storage = '  using Storage = std::unique_ptr<CharT[]>;'
assert old_storage in s, 'Storage typedef not found'
s = s.replace(old_storage, new_storage)

old_alloc = '    return ExternalStringsCage::GetInstance()->Allocate<CharT>(length);'
new_alloc = '    return std::make_unique_for_overwrite<CharT[]>(length);'
assert old_alloc in s, 'cage Allocate call not found'
s = s.replace(old_alloc, new_alloc)

old_seal = '    ExternalStringsCage::GetInstance()->Seal(storage_.get(), length_);'
new_seal = '    (void)0;'
assert old_seal in s, 'cage Seal call not found'
s = s.replace(old_seal, new_seal)

open(path, 'w').write(s)
print('patched external string storage to plain heap')
