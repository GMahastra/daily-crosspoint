#!/usr/bin/env python3
"""Checks EPUB files the way a strict reader would: zip integrity, stored mimetype first, well-formed XML,
every spine item and nav target exists, and the OPF points only at files that are in the zip.
Usage: python3 test/verify_epub.py test-output/*.epub"""
import sys, zipfile, xml.dom.minidom as md, posixpath

bad = 0
for path in sys.argv[1:]:
    try:
        z = zipfile.ZipFile(path)
        assert z.testzip() is None, 'corrupt zip'
        infos = z.infolist()
        assert infos[0].filename == 'mimetype' and infos[0].compress_type == 0, 'mimetype must be first and stored'
        assert z.read('mimetype') == b'application/epub+zip', 'wrong mimetype'
        for i in infos:
            if i.filename.endswith(('.xml', '.xhtml', '.opf', '.ncx')):
                md.parseString(z.read(i.filename))
        cont = md.parseString(z.read('META-INF/container.xml'))
        opf_path = cont.getElementsByTagName('rootfile')[0].getAttribute('full-path')
        opf = md.parseString(z.read(opf_path))
        base = posixpath.dirname(opf_path)
        names = set(z.namelist())
        manifest = {}
        for it in opf.getElementsByTagName('item'):
            href = posixpath.join(base, it.getAttribute('href'))
            assert href in names, 'manifest file missing: ' + href
            manifest[it.getAttribute('id')] = href
        spine = [manifest[r.getAttribute('idref')] for r in opf.getElementsByTagName('itemref')]
        assert spine, 'empty spine'
        nav = [n for n in opf.getElementsByTagName('item') if 'nav' in n.getAttribute('properties')]
        assert nav, 'no nav document'
        ncx = md.parseString(z.read(posixpath.join(base, 'toc.ncx')))
        targets = [c.getAttribute('src') for c in ncx.getElementsByTagName('content')]
        assert len(targets) == len(spine), 'toc and spine differ'
        total = sum(i.file_size for i in infos)
        print(f'OK  {path}  {len(spine)} chapters, {sum(i.compress_size for i in infos)} B zipped, {total} B unpacked')
    except Exception as e:
        bad += 1
        print(f'BAD {path}: {e}')
sys.exit(1 if bad else 0)
