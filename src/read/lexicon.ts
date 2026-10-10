/**
 * Offline Turkish → English glossary. Keys are lowercase citation forms.
 * Lookups strip common suffixes, so one entry covers kitap / kitabı / kitapta.
 */
const LINES = `
merhaba hello
selam hello
teşekkür thanks
teşekkürler thanks
günaydın good morning
evet yes
hayır no
tamam okay
lütfen please
ve and
veya or
ile with
için for
gibi like
kadar until
göre according to
karşı against
ama but
fakat but
ancak however
çünkü because
diye saying
ki that
ise as for
eğer if
hem both
ne what
ya or
değil not
mı question
mi question
mu question
mü question
bir a
bu this
şu that
o that
bunlar these
şunlar those
onlar they
ben I
sen you
biz we
siz you
bana to me
sana to you
beni me
seni you
benim my
senin your
onun his
bizim our
sizin your
onların their
var there is
yok there isn't
çok very
az little
daha more
en most
pek quite
hiç never
her every
bazı some
birkaç a few
bütün all
tüm all
başka other
aynı same
şöyle like this
böyle like this
öyle like that
şimdi now
bugün today
dün yesterday
yarın tomorrow
sonra after
önce before
hep always
bazen sometimes
artık anymore
henüz yet
hâlâ still
sadece only
yalnız only
bile even
yani that is
mesela for example
örneğin for example
iyi good
kötü bad
güzel beautiful
büyük big
küçük small
yeni new
eski old
uzun long
kısa short
kolay easy
zor hard
doğru correct
yanlış wrong
önemli important
farklı different
olmak to be
etmek to do
yapmak to do
gitmek to go
gelmek to come
demek to say
görmek to see
bilmek to know
istemek to want
vermek to give
almak to take
bakmak to look
çalışmak to work
başlamak to start
bitmek to end
kalmak to stay
durmak to stop
konuşmak to speak
yazmak to write
okumak to read
düşünmek to think
anlamak to understand
sevmek to love
kullanmak to use
bulmak to find
çıkmak to go out
girmek to enter
açmak to open
beklemek to wait
yaşamak to live
söylemek to say
sormak to ask
öğrenmek to learn
öğretmek to teach
yemek to eat
içmek to drink
uyumak to sleep
yürümek to walk
ol be
et do
yap do
git go
gid go
gel come
de say
gör see
bil know
iste want
ver give
al take
bak look
çalış work
başla start
bit end
kal stay
dur stop
konuş speak
yaz write
oku read
düşün think
anla understand
sev love
kullan use
bul find
çık leave
gir enter
aç open
bekle wait
yaşa live
söyle say
sor ask
öğren learn
öğret teach
ye eat
iç drink
uyu sleep
yürü walk
gün day
hafta week
ay month
yıl year
zaman time
saat hour
dakika minute
sabah morning
akşam evening
gece night
öğle noon
ev house
okul school
iş work
kitap book
yazı piece
kelime word
cümle sentence
dil language
türkçe Turkish
ingilizce English
insan person
kadın woman
erkek man
çocuk child
arkadaş friend
aile family
anne mother
baba father
kardeş sibling
dünya world
ülke country
şehir city
yer place
yol road
su water
hava weather
yağmur rain
güneş sun
deniz sea
dağ mountain
ağaç tree
çiçek flower
hayvan animal
ekmek bread
kahve coffee
çay tea
para money
fiyat price
sorun problem
çözüm solution
fikir idea
konu topic
başlık title
sayı number
bölüm part
sezon season
okuyucu reader
yazar writer
yazılım software
sistem system
veri data
model model
şirket company
kullanıcı user
internet internet
telefon phone
bilgisayar computer
program program
kod code
hata error
kural rule
anlam meaning
çeviri translation
hayat life
hikaye story
haber news
soru question
cevap answer
neden reason
nasıl how
nerede where
nereye where to
nereden where from
kim who
hangi which
niye why
burada here
şurada there
orada there
içinde inside
üstünde on
altında under
yanında next to
arasında between
beri since
doğru toward
ilk first
son last
orta middle
genç young
yaşlı old
mutlu happy
üzgün sad
yorgun tired
aç hungry
tok full
hızlı fast
yavaş slow
sıcak hot
soğuk cold
temiz clean
kirli dirty
kolay easy
güzel nice
kötü bad
beyaz white
siyah black
kırmızı red
mavi blue
yeşil green
sarı yellow
bugünkü today's
şimdiki current
geçen last
gelecek future
lazım necessary
gerek necessary
mümkün possible
imkansız impossible
belki maybe
tabii of course
elbette of course
maalesef unfortunately
aslında actually
gerçekten really
bence in my opinion
bana göre in my opinion
mesela for example
özellikle especially
genellikle usually
neredeyse almost
yaklaşık about
biraz a little
fazla too much
yeterli enough
birlikte together
tek alone
kendi own
şey thing
herkes everyone
hiç kimse nobody
hiçbir none
birisi someone
insanlar people
çocuklar children
arkadaşlar friends
günler days
yıllar years
kitaplar books
evler houses
okullar schools
işler jobs
yazılar pieces
kelimeler words
cümleler sentences
sorular questions
cevaplar answers
fikirler ideas
haberler news
hikayeler stories
sistemler systems
modeller models
kullanıcılar users
şirketler companies
programlar programs
hatalar errors
kurallar rules
anlamlar meanings
merhaba hello
aziz dear
okuyucu reader
sevgili dear
destek support
hazır ready
yine again
özenle carefully
seçilip selected
toplanmış collected
sayı issue
sezon season
huzur presence
şükran gratitude
yazılımcı developer
süreç process
ilgili related
derin deep
dağıtık distributed
hafta week
son weekend
okuma reading
boykot boycott
günlük journal
öğretmen teacher
öğrenci student
kapı door
pencere window
masa table
kalem pen
defter notebook
araba car
sinir nerve
sınır border
`.trim();

export const LEXICON: ReadonlyMap<string, string> = new Map(
  LINES.split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const space = line.indexOf(' ');
      return [line.slice(0, space), line.slice(space + 1)] as const;
    }),
);

/** Nouns safe to check for plural and locative harmony. */
export const NATIVE_NOUNS = [
  'ev',
  'okul',
  'kitap',
  'kapı',
  'pencere',
  'masa',
  'kalem',
  'defter',
  'araba',
  'arkadaş',
  'öğretmen',
  'öğrenci',
  'çocuk',
  'anne',
  'baba',
  'kardeş',
  'göz',
  'el',
  'gün',
  'gece',
  'sabah',
  'akşam',
  'yıl',
  'hafta',
  'iş',
  'yazı',
  'kelime',
  'cümle',
  'soru',
  'cevap',
  'şehir',
  'ülke',
  'yer',
  'yol',
  'su',
  'ekmek',
  'para',
  'fikir',
  'haber',
  'hikaye',
  'kural',
  'hata',
  'anlam',
] as const;

/** Stems whose final consonant softens before a vowel suffix. */
export const SOFT_STEMS: Record<string, string> = {
  kitap: 'kitab',
  ağaç: 'ağac',
  çocuk: 'çocuğ',
  renk: 'reng',
  köpek: 'köpeğ',
  kulak: 'kulağ',
  ayak: 'ayağ',
  yaprak: 'yaprağ',
  çiçek: 'çiçeğ',
  inek: 'ineğ',
  ekmek: 'ekmeğ',
  yürek: 'yüreğ',
  bıçak: 'bıçağ',
  sokak: 'sokağ',
  yatak: 'yatağ',
  bardak: 'bardağ',
  uçak: 'uçağ',
  cevap: 'cevab',
  sebep: 'sebeb',
  mektup: 'mektub',
  dolap: 'dolab',
  çorap: 'çorab',
  kapak: 'kapağ',
  konuk: 'konuğ',
  dilek: 'dileğ',
  kanat: 'kanad',
};
