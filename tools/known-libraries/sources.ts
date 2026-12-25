import { gunzipSync } from "node:zlib";
import { WANTED, type Wanted } from "./packages.ts";

/** One package to learn from. `files`: which ones in it. */
export interface Source { name: string; version: string; url: string; files: RegExp }

const ARCHIVES = /\.a$|crt[^/]*\.o$/;
type Family = "debian" | "alpine" | "fedora";

const DEBIAN = { bookworm: "12", trixie: "13", bullseye: "11" };
const OLD_DEBIAN = { wheezy: "7", jessie: "8", stretch: "9", buster: "10" };
const UBUNTU = { trusty: "14.04", xenial: "16.04", bionic: "18.04", focal: "20.04", jammy: "22.04", noble: "24.04", resolute: "26.04", stonking: "26.10" };
const OLD_UBUNTU = { questing: "25.10", plucky: "25.04", mantic: "23.10", kinetic: "22.10", eoan: "19.10" };
const ALPINE = Array.from({ length: 22 }, (_, i) => `3.${i + 3}`);
const FEDORA = Array.from({ length: 20 }, (_, i) => String(i + 24));

export const get = async (url: string, tries = 4): Promise<Response | null> => {
  for (let i = 0; i < tries; i++) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(300_000) }).catch(() => null);
    if (answer?.ok) return answer;
    if (answer?.status === 404 || answer?.status === 403) return null;
    await Bun.sleep(2000 * (i + 1));
  }
  return null;
};

function wantedOf(family: Family, name: string): [string, Wanted][] {
  return Object.entries(WANTED).filter(([, wanted]) => wanted[family]?.test(name));
}

/** The packages in an index of Debian or Ubuntu. */
async function fromDebian(server: string, folder: string, release: string, components = ["main", "universe"]): Promise<Source[]> {
  const found: Source[] = [];
  for (const component of components) {
    const answer = await get(`${server}/dists/${folder}/${component}/binary-amd64/Packages.gz`);
    if (!answer) continue;
    for (const entry of gunzipSync(await answer.bytes()).toString().split("\n\n")) {
      const field = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(entry)?.[1] ?? "";
      for (const [name, { files }] of wantedOf("debian", field("Package"))) found.push({ name, version: `${field("Version").replace(/^\d+:/, "")} of ${release}`, url: `${server}/${field("Filename")}`, files: files ?? ARCHIVES });
    }
  }
  return found;
}

async function fromAlpine(release: string): Promise<Source[]> {
  const found: Source[] = [];
  for (const repository of ["main", "community"]) {
    const server = `https://dl-cdn.alpinelinux.org/alpine/v${release}/${repository}/x86_64`;
    const answer = await get(`${server}/APKINDEX.tar.gz`);
    if (!answer) continue;
    for (const entry of gunzipSync(await answer.bytes()).toString().split("\n\n")) {
      const [package_, version] = [/^P:(.*)$/m.exec(entry)?.[1], /^V:(.*)$/m.exec(entry)?.[1]];
      if (package_) for (const [name, { files }] of wantedOf("alpine", package_)) found.push({ name, version: `${version} of Alpine ${release}`, url: `${server}/${package_}-${version}.apk`, files: files ?? ARCHIVES });
    }
  }
  return found;
}

/** The links of a page that lists a folder. */
const linksIn = async (url: string) => [...((await (await get(url))?.text()) ?? "").matchAll(/href="([^"?/][^"]*)"/g)].map(([, link]) => decodeURIComponent(link!));

async function fromFolder(url: string, release: string): Promise<Source[]> {
  return (await linksIn(url)).flatMap((file) => {
    const [, name, version] = /^(.+)-([^-]+-[^-]+)\.x86_64\.rpm$/.exec(file) ?? [];
    return name === undefined ? [] : wantedOf("fedora", name).map(([library, { files }]) => ({ name: library, version: `${version} of ${release}`, url: url + encodeURIComponent(file), files: files ?? ARCHIVES }));
  });
}

async function fromFedora(release: string): Promise<Source[]> {
  const letters = ["g", "l", "o", "z", "n", "p", "e"];
  for (const server of ["https://archives.fedoraproject.org/pub/archive/fedora/linux", "https://dl.fedoraproject.org/pub/fedora/linux"]) {
    const all = (await Promise.all(letters.map((letter) => fromFolder(`${server}/releases/${release}/Everything/x86_64/os/Packages/${letter}/`, `Fedora ${release}`)))).flat();
    if (all.length > 0) return all;
  }
  return [];
}

/** All the versions of Arch, which always has the last one. */
async function fromArch(): Promise<Source[]> {
  const all = await Promise.all(Object.entries(WANTED).filter(([, { arch }]) => arch).map(async ([name, { arch, files }]) => {
    const url = `https://archive.archlinux.org/packages/${arch![0]}/${arch}/`;
    return (await linksIn(url)).flatMap((file) => {
      const version = new RegExp(`^${arch}-([\\d.]+(?:\\+[^-]*)?-[\\d.]+)-x86_64\\.pkg\\.tar\\.(?:xz|zst)$`).exec(file)?.[1];
      return version === undefined ? [] : [{ name, version: `${version} of Arch`, url: url + encodeURIComponent(file), files: files ?? ARCHIVES }];
    });
  }));
  // The versions of the compiler are large, and only the first two numbers change its libraries.
  return [...new Map(all.flat().map((source) => [source.name.startsWith("lib") ? `${source.name} ${/^\d+(\.\d+)?/.exec(source.version)![0]}` : source.url, source])).values()];
}

/** Each update of glibc in Ubuntu: a program for a challenge is often built in an image that is some months old. */
async function updatesOfUbuntu(series: string, release: string): Promise<Source[]> {
  const versions = new Set<string>();
  let next: string | undefined = `https://api.launchpad.net/1.0/ubuntu/+archive/primary?ws.op=getPublishedBinaries&binary_name=libc6-dev&exact_match=true&ws.size=100&distro_arch_series=https://api.launchpad.net/1.0/ubuntu/${series}/amd64`;
  while (next) {
    const page = await (await get(next))?.json() as { entries: { binary_package_version: string }[]; next_collection_link?: string } | undefined;
    for (const { binary_package_version } of page?.entries ?? []) versions.add(binary_package_version);
    next = page?.next_collection_link;
  }
  return [...versions].map((version) => ({ name: "glibc", version: `${version} of Ubuntu ${release}`, url: `https://launchpad.net/ubuntu/+archive/primary/+files/libc6-dev_${version}_amd64.deb`, files: ARCHIVES }));
}

/** The same for Debian. */
async function updatesOfDebian(): Promise<Source[]> {
  const list = await (await get("https://snapshot.debian.org/mr/binary/libc6-dev/"))?.json() as { result: { binary_version: string }[] };
  const found: Source[] = [];
  for (const { binary_version: version } of list.result) {
    const release = /\+deb(\d+)u\d+$/.exec(version)?.[1];
    if (!release) continue;
    const files = await (await get(`https://snapshot.debian.org/mr/binary/libc6-dev/${encodeURIComponent(version)}/binfiles`))?.json() as { result: { architecture: string; hash: string }[] } | undefined;
    const hash = files?.result.find(({ architecture }) => architecture === "amd64")?.hash;
    if (hash) found.push({ name: "glibc", version: `${version} of Debian ${release}`, url: `https://snapshot.debian.org/file/${hash}`, files: ARCHIVES });
  }
  return found;
}

/** The compilers of Bootlin for small systems, which have uClibc and musl. */
async function fromBootlin(): Promise<Source[]> {
  const url = "https://toolchains.bootlin.com/downloads/releases/toolchains/x86-64/tarballs/";
  return (await linksIn(url)).flatMap((file) => {
    const [, libc, version] = /^x86-64--(\w+)--(.+)\.tar\.(?:bz2|xz)$/.exec(file) ?? [];
    const name = { uclibc: "uClibc", musl: "musl" }[libc ?? ""];
    return name ? [{ name, version: `${version} of Bootlin`, url: url + file, files: /sysroot\/(usr\/)?lib\/(lib(c|m|pthread|crypt|dl|rt|util|resolv|nsl)\.a|crt[^/]*\.o)$/ }] : [];
  });
}

/** The standard library of Rust. The one for musl has its own libc. */
async function fromRust(): Promise<Source[]> {
  const stable = await (await get("https://static.rust-lang.org/dist/channel-rust-stable.toml"))!.text();
  const last = Number(/^\[pkg\.rust\]\nversion = "1\.(\d+)/m.exec(stable)![1]);
  return Array.from({ length: last - 39 }, (_, i) => `1.${i + 40}.0`).flatMap((version) => ["gnu", "musl"].map((libc) => ({
    name: "Rust", version: `${version} for ${libc}`, url: `https://static.rust-lang.org/dist/rust-std-${version}-x86_64-unknown-linux-${libc}.tar.xz`, files: /\.rlib$|self-contained\/.*\.[ao]$/,
  })));
}

/** All the sources, without the ones that are there two times. */
export async function findSources(): Promise<Source[]> {
  const all = await Promise.all([
    ...Object.entries(DEBIAN).map(([folder, release]) => fromDebian("http://deb.debian.org/debian", folder, `Debian ${release}`, ["main"])),
    ...Object.entries(OLD_DEBIAN).map(([folder, release]) => fromDebian("http://archive.debian.org/debian", folder, `Debian ${release}`, ["main"])),
    ...Object.entries(UBUNTU).flatMap(([folder, release]) => ["", "-updates"].map((more) => fromDebian("http://archive.ubuntu.com/ubuntu", folder + more, `Ubuntu ${release}`))),
    ...Object.entries(OLD_UBUNTU).map(([folder, release]) => fromDebian("http://old-releases.ubuntu.com/ubuntu", folder, `Ubuntu ${release}`)),
    ...Object.entries(UBUNTU).map(([series, release]) => updatesOfUbuntu(series, release)),
    updatesOfDebian(), fromBootlin(), fromRust(), fromArch(),
    ...ALPINE.map(fromAlpine), ...FEDORA.map(fromFedora),
    fromFolder("https://vault.centos.org/7.9.2009/os/x86_64/Packages/", "CentOS 7"),
    fromFolder("https://dl.rockylinux.org/vault/rocky/8.10/PowerTools/x86_64/os/Packages/g/", "Rocky 8"),
    fromFolder("https://dl.rockylinux.org/pub/rocky/9/devel/x86_64/os/Packages/g/", "Rocky 9"),
    fromFolder("https://dl.rockylinux.org/pub/rocky/9/CRB/x86_64/os/Packages/l/", "Rocky 9"),
  ]);
  return [...new Map(all.flat().map((source) => [`${source.name} ${source.version} ${source.url.split("/").at(-1)}`, source])).values()];
}
