/**
 * Lessons the phone can teach with no network.
 * Each one is a full tutor turn: nuance, a real example, and a different
 * sentence to translate. The model extends this bank once Wi-Fi is up.
 */

export type BankLesson = {
  word: string;
  partOfSpeech: 'verb' | 'noun' | 'adjective' | 'phrase';
  englishMeaning: string;
  bilingualExplanation: string;
  pronunciation: string;
  exampleTurkish: string;
  exampleEnglish: string;
  challengePrompt: string;
  referenceAnswer: string;
  correctionGuidance: string;
};

export const LESSON_BANK: BankLesson[] = [
  {
    word: 'kanıksamak',
    partOfSpeech: 'verb',
    englishMeaning: 'to become so used to something that it no longer surprises or bothers you',
    bilingualExplanation:
      'Kanıksamak — to become so accustomed to something that it no longer surprises or bothers you. Bir duruma o kadar alışmak ki artık onu garip bulmamak veya tepki göstermemek. Alışmak is simply getting used to something. Kanıksamak is duller: the shock has worn off, and you have stopped reacting.',
    pronunciation: 'ka-nık-sa-MAK — stress the last syllable, like most Turkish verbs.',
    exampleTurkish:
      'İnsanların kötü davranışlarını o kadar kanıksadık ki artık gözümüzü bile kırpmıyoruz.',
    exampleEnglish:
      "We've become so accustomed to people behaving badly that we don't even react anymore.",
    challengePrompt:
      'After years in the city, the traffic noise no longer bothers her at all.',
    referenceAnswer: 'Yıllardır şehirde yaşadığı için trafik gürültüsünü tamamen kanıksadı.',
    correctionGuidance:
      'Accept any natural sentence where the person has grown numb to the noise, not merely "she likes traffic". The verb should be a form of kanıksamak. A close alternative is alışmak, but point out that it misses the numbness.',
  },
  {
    word: 'yetinmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to make do with something, to settle for less than you wanted',
    bilingualExplanation:
      'Yetinmek means you stop pushing and accept what you have. İstediğinden azına razı olmak. It is not quite "to be enough" (yetmek). Yetinmek is a choice: you could ask for more, and you decide not to.',
    pronunciation: 'ye-TIN-mek — the stress still falls on the last syllable: ye-tin-MEK.',
    exampleTurkish: 'Tatilde pahalı bir otele yetinmedik, evde kaldık.',
    exampleEnglish: 'We did not settle for an expensive hotel on holiday; we stayed home.',
    challengePrompt: 'He did not have time to cook, so he settled for a bowl of soup.',
    referenceAnswer: 'Yemek yapacak vakti olmadığı için bir kase çorbayla yetindi.',
    correctionGuidance:
      'The learner should show that soup was the lesser option he accepted. "Çorba içti" is grammatical but misses yetinmek. With ile / -le is the natural collocation: çorbayla yetinmek.',
  },
  {
    word: 'savsaklamak',
    partOfSpeech: 'verb',
    englishMeaning: 'to put something off because you do not feel like doing it',
    bilingualExplanation:
      'Savsaklamak is postponing on purpose, usually from laziness or avoidance. Ertelemek can be neutral — you reschedule. Savsaklamak judges it: you are letting it slide. İşi bilerek ağırdan almak, üstüne düşmemek.',
    pronunciation: 'sav-sak-la-MAK',
    exampleTurkish: 'Raporu haftalardır savsaklıyorum, yarın gerçekten oturmam lazım.',
    exampleEnglish: 'I have been putting the report off for weeks; tomorrow I really have to sit down with it.',
    challengePrompt: 'She keeps putting off the phone call because she is afraid of the answer.',
    referenceAnswer: 'Cevaptan korktuğu için o telefonu sürekli savsaklıyor.',
    correctionGuidance:
      'Fear as the reason is welcome. Do not require one exact clause order. Reject a sentence that only says she forgot (unutmak) unless the learner also shows she is avoiding the call.',
  },
  {
    word: 'geçiştirmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to brush something off, to deal with it superficially so you can move on',
    bilingualExplanation:
      'Geçiştirmek is getting past a topic, a question, or a task without really handling it. Üstünü kapatmak, ayrıntıya girmemek. You might geçiştir a question with a joke, or geçiştir homework by writing anything. The thing is not finished; it is waved through.',
    pronunciation: 'ge-çiş-tir-MEK',
    exampleTurkish: 'Soruyu şakayla geçiştirdi, asıl cevabı vermedi.',
    exampleEnglish: 'He brushed the question off with a joke and never actually answered it.',
    challengePrompt: 'I skimmed the last chapter just to get it over with.',
    referenceAnswer: 'Son bölümü bir an önce bitsin diye geçiştirdim.',
    correctionGuidance:
      'Look for a superficial pass over the chapter, not "I read it carefully". Geçiştirmek does not need the word "chapter" in a particular case, but the verb itself should appear.',
  },
  {
    word: 'göze almak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to accept a risk or a cost with your eyes open',
    bilingualExplanation:
      'Göze almak is not just "to try". You have seen the downside and you take it anyway. Riski, masrafı ya da tepkiyi bilerek kabul etmek. People göze alır danger, expense, or looking foolish. The thing you accept usually takes the accusative: riski göze almak.',
    pronunciation: 'gö-ze al-MAK — two words; almak is the verb that conjugates.',
    exampleTurkish: 'İşini kaybetmeyi göze alarak müdüre gerçeği söyledi.',
    exampleEnglish: 'He told his manager the truth, knowing he might lose his job.',
    challengePrompt: 'We are willing to pay more if the repair is done properly.',
    referenceAnswer: 'Tamir düzgün yapılırsa daha fazla para ödemeyi göze alıyoruz.',
    correctionGuidance:
      'A valid answer accepts the extra cost on purpose. "Daha fazla öderiz" is only partial unless the willingness to take that cost is clear. The idiom is göze almak, not göze gelmek.',
  },
  {
    word: 'umursamamak',
    partOfSpeech: 'verb',
    englishMeaning: 'to not care, to be indifferent about something that might deserve a reaction',
    bilingualExplanation:
      'Umursamamak is a shrug. Önem vermemek, aldırmamak. It can be healthy ("I stopped caring what they think") or careless ("he does not care about the mess"). Umurunda olmamak is the same feeling in a different shape: onun umurunda değil.',
    pronunciation: 'u-mur-sa-ma-MAK — the negative -ma- is in the middle of the word.',
    exampleTurkish: 'Herkes ne der diye umursamadan istediği bölümü seçti.',
    exampleEnglish: 'She picked the department she wanted, without caring what everyone would say.',
    challengePrompt: 'He does not care that the meeting has already started.',
    referenceAnswer: 'Toplantının çoktan başlamış olmasını umursamıyor.',
    correctionGuidance:
      'Indifference is the target, not anger. "Kızmıyor" is a different feeling. Either umursamamak or umurunda olmamak can be fully correct.',
  },
  {
    word: 'tedirgin',
    partOfSpeech: 'adjective',
    englishMeaning: 'uneasy, on edge, waiting for something uncomfortable to happen',
    bilingualExplanation:
      'Tedirgin is a quiet unrest. Korkmak is sharper; tedirgin is the feeling that something is off and you cannot settle. İçinin rahat olmaması. You can be tedirgin before a conversation, in a silent room, or when someone is late. The verb is tedirgin olmak or tedirgin etmek.',
    pronunciation: 'te-dir-GIN — gın rhymes with "sun", not "seen".',
    exampleTurkish: 'Cevap gelmeyince bütün gün tedirgin dolaştım.',
    exampleEnglish: 'When no reply came, I spent the whole day on edge.',
    challengePrompt: 'The long silence at the table made everyone uneasy.',
    referenceAnswer: 'Masadaki uzun sessizlik herkesi tedirgin etti.',
    correctionGuidance:
      'Tedirgin etmek fits when the silence causes the feeling. "Herkes korktu" is stronger than the English and only partial. Accept tedirgin oldu if the sentence still shows the silence as the cause.',
  },
  {
    word: 'özlemek',
    partOfSpeech: 'verb',
    englishMeaning: 'to miss someone or something you are separated from',
    bilingualExplanation:
      'Özlemek is the ache of absence. Birini ya da bir yeri yanında olmadığı için istemek. English "miss" also means fail to hit or fail to notice; özlemek does not. You özlersin a person, a city, a season. Hasret çekmek is more literary and heavier.',
    pronunciation: 'öz-le-MEK',
    exampleTurkish: 'İstanbul’u özlemiyorum, insanlarını özlüyorum.',
    exampleEnglish: 'I do not miss Istanbul; I miss the people there.',
    challengePrompt: 'After a month abroad she started to miss her mother’s cooking.',
    referenceAnswer: 'Bir aylık yurtdışından sonra annesinin yemeklerini özlemeye başladı.',
    correctionGuidance:
      'The object is the cooking, not the mother alone. "Annesini özledi" is only partial. Possessive on the food is natural: annesinin yemeklerini özlemek.',
  },
  {
    word: 'üstlenmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to take something on as your own responsibility',
    bilingualExplanation:
      'Üstlenmek is putting a job on your own shoulders. Sorumluluğu ya da görevi kendine almak. You üstlenirsin a task, the blame, or the cost. It is more formal than "ben yaparım" and clearer than almak alone, which is too broad.',
    pronunciation: 'üst-len-MEK',
    exampleTurkish: 'Toplantıyı ayarlama işini kimse istemeyince ben üstlendim.',
    exampleEnglish: 'When nobody wanted to organize the meeting, I took it on.',
    challengePrompt: 'She took the blame so the rest of the team would not get in trouble.',
    referenceAnswer: 'Ekibin geri kalanı zor durumda kalmasın diye suçu üstlendi.',
    correctionGuidance:
      'Suçu üstlenmek is the set phrase for taking the blame. "Özür diledi" does not say she accepted responsibility. Accept suçu üzerine almak as a natural alternative.',
  },
  {
    word: 'içine sinmemek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to not sit right with you; to feel in your gut that something is wrong or not good enough',
    bilingualExplanation:
      'İçine sinmemek is a body judgment. Aklın kabul etse bile için rahat etmiyor. You say it about work you rushed, a decision you regret, or food you did not enjoy. İçime sinmedi means "I am not at peace with it". The positive, içine sinmek, means it finally feels right.',
    pronunciation: 'i-çi-ne sin-me-MEK — sinmemek conjugates: sinmedi, sinmiyor.',
    exampleTurkish: 'Metni acele bitirdim ama hiç içime sinmedi.',
    exampleEnglish: 'I finished the text in a rush, and I do not feel good about it at all.',
    challengePrompt: 'He agreed to the plan, but it still does not sit right with him.',
    referenceAnswer: 'Planı kabul etti ama hâlâ içine sinmiyor.',
    correctionGuidance:
      'The agreement and the unease should both be there. "Planı beğenmedi" is close but flatter. The idiom needs içine sinmemek, not içine girmek.',
  },
  {
    word: 'ağırına gitmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to hurt your pride; to feel a remark or an act as a personal slight',
    bilingualExplanation:
      'Ağırına gitmek is when something lands too heavily on you. Kırılmak, onuruna dokunmak. A joke, a small job, or being left out can ağırına gitmek. It is not physical weight. The person who feels it is the possessor: benim ağırına gitti.',
    pronunciation: 'a-ğı-rı-na git-MEK',
    exampleTurkish: 'Herkesin içinde eleştirilmek ağırına gitti.',
    exampleEnglish: 'Being criticized in front of everyone wounded his pride.',
    challengePrompt: 'It bothered her that they did not ask for her opinion.',
    referenceAnswer: 'Fikrini sormamaları ağırına gitti.',
    correctionGuidance:
      'The slight is being left out of the decision. "Kızdı" is only partial. Possessive + ağırına gitmek is the pattern: onun ağırına gitti, or the implicit subject with ağırına gitti.',
  },
  {
    word: 'göze batmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to be conspicuous in an annoying or awkward way',
    bilingualExplanation:
      'Göze batmak is sticking out so that people cannot ignore you. Dikkat çekmek can be neutral or even good. Göze batmak is usually unwanted: a loud shirt, a mistake, someone who talks too much. Gözüne batmak means it gets on a particular person’s nerves.',
    pronunciation: 'gö-ze bat-MAK',
    exampleTurkish: 'Siyah takımın arasında kırmızı ceket iyice göze batıyordu.',
    exampleEnglish: 'Among the black suits, the red jacket really stood out.',
    challengePrompt: 'His constant joking started to get on everyone’s nerves.',
    referenceAnswer: 'Sürekli şaka yapması herkesin gözüne batmaya başladı.',
    correctionGuidance:
      'Annoyance from being conspicuous is the target. "Komik değildi" misses it. Both göze batmak and gözüne batmak can be correct here.',
  },
  {
    word: 'ayak uydurmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to keep up with a pace, a person, or a change',
    bilingualExplanation:
      'Ayak uydurmak is matching someone else’s step. Hıza, düzene ya da bir değişime yetişmek. You ayak uydurursun a fast walker, a new job, or a city that will not slow down. Yetişmek is arriving in time. Ayak uydurmak is staying in step over a stretch.',
    pronunciation: 'a-yak uy-dur-MAK',
    exampleTurkish: 'İlk ay yeni ekibin temposuna ayak uydurmakta zorlandı.',
    exampleEnglish: 'In the first month she struggled to keep up with the new team’s pace.',
    challengePrompt: 'Older shops are finding it hard to keep up with online prices.',
    referenceAnswer: 'Eski dükkânlar internetteki fiyatlara ayak uydurmakta zorlanıyor.',
    correctionGuidance:
      'The struggle should be ongoing, not a single late delivery. "Fiyatları bilmiyorlar" is incorrect. Ayak uydurmak takes the dative: fiyatlara ayak uydurmak.',
  },
  {
    word: 'idare etmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to get by, to manage with what you have, or to run something for now',
    bilingualExplanation:
      'İdare etmek has two everyday uses. One is making do: bu kadarıyla idare ederiz, we can get by on this. The other is running a place: dükkânı idare ediyor. In this lesson the first one matters. It is practical, not heroic. Yetinmek accepts less as a decision; idare etmek says "this will do for now".',
    pronunciation: 'i-da-re et-MEK — etmek conjugates: idare etti, idare ediyor.',
    exampleTurkish: 'Maaş yatana kadar eldeki parayla idare edeceğiz.',
    exampleEnglish: 'We will get by on the money we have until payday.',
    challengePrompt: 'The old phone still works well enough for now.',
    referenceAnswer: 'Eski telefon şimdilik idare ediyor.',
    correctionGuidance:
      'Accept a sentence that says the phone is sufficient for the moment. "Telefon çalışıyor" is only partial. İdare etmek should be in the sentence.',
  },
  {
    word: 'çekingen',
    partOfSpeech: 'adjective',
    englishMeaning: 'shy, hesitant to step forward or speak',
    bilingualExplanation:
      'Çekingen describes someone who holds back. Utangaç is shy around people. Çekingen is broader: hesitant to ask, to start, to take a seat. Çekinmek is the verb, to hesitate out of reserve. A çekingen person is not necessarily afraid; they are slow to put themselves forward.',
    pronunciation: 'çe-kin-GEN',
    exampleTurkish: 'Toplantıda fikri vardı ama çekingen olduğu için söylemedi.',
    exampleEnglish: 'She had an opinion in the meeting, but she was too hesitant to say it.',
    challengePrompt: 'He is too shy to ask the waiter for a different table.',
    referenceAnswer: 'Garsona başka masa istemeye çekiniyor.',
    correctionGuidance:
      'Either çekingen or çekinmek can be fully correct. "Korkuyor" is stronger than shy and only partial unless the sentence is otherwise natural. The request is a different table, not the bill.',
  },
  {
    word: 'hüzün',
    partOfSpeech: 'noun',
    englishMeaning: 'a soft, lingering sadness',
    bilingualExplanation:
      'Hüzün is not a crisis. Hafif, içe işleyen bir üzüntü. Üzüntü can be about a specific blow. Hüzün hangs in a room, an evening, a song. You feel it: hüzün duymak, or you are in it: hüzünlenmek. Turkish uses it for a mood as often as for an event.',
    pronunciation: 'hü-ZÜN — the ü is like the vowel in French "lune".',
    exampleTurkish: 'Akşam ışığı odaya ince bir hüzün bıraktı.',
    exampleEnglish: 'The evening light left a thin sadness in the room.',
    challengePrompt: 'That old song always fills her with a gentle sadness.',
    referenceAnswer: 'O eski şarkı onu her zaman hafif bir hüzne boğar.',
    correctionGuidance:
      'A gentle mood is enough; do not require tears. "Üzülüyor" is partial if the song and the softness disappear. Hüzün, hüzünlenmek, or hüzne boğulmak can all be correct.',
  },
  {
    word: 'farkına varmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to come to realize something you had not noticed',
    bilingualExplanation:
      'Farkına varmak is the moment of noticing. Fark etmek is the same idea, a little more everyday. Anlamak can be understanding an explanation. Farkına varmak is realizing a fact that was already in front of you. The thing noticed takes the genitive plus -ın farkına varmak: hatanın farkına varmak.',
    pronunciation: 'far-kı-na var-MAK',
    exampleTurkish: 'Ancak hesabı görünce ne kadar harcadığımızın farkına vardık.',
    exampleEnglish: 'We only realized how much we had spent when we saw the bill.',
    challengePrompt: 'She did not realize the door was open until the cat got out.',
    referenceAnswer: 'Kedi çıkana kadar kapının açık olduğunun farkına varmadı.',
    correctionGuidance:
      'The realization has to be late. "Kapı açıktı" with no moment of noticing is incorrect. Farkına varmak or fark etmek can both be accepted.',
  },
  {
    word: 'sıradanlaşmak',
    partOfSpeech: 'verb',
    englishMeaning: 'to become ordinary, to lose the specialness something once had',
    bilingualExplanation:
      'Sıradanlaşmak is what happens when the new wears off. Sıradan means ordinary. The verb says a thing slid into the ordinary: a ritual, a view, a relationship. Kanıksamak is about your reaction going numb. Sıradanlaşmak is about the thing itself becoming plain.',
    pronunciation: 'sı-ra-dan-laş-MAK',
    exampleTurkish: 'Her sabah aynı yoldan yürüyünce manzara sıradanlaştı.',
    exampleEnglish: 'Once I walked the same road every morning, the view became ordinary.',
    challengePrompt: 'Daily calls to his family have become just another habit.',
    referenceAnswer: 'Ailesini her gün araması artık sıradanlaştı.',
    correctionGuidance:
      'The change over time matters. "Ailesini arıyor" is incorrect. Do not accept kanıksamak as fully correct here: that would describe him growing numb, not the calls becoming ordinary. Mention the difference if the learner uses it.',
  },
  {
    word: 'görmezden gelmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to deliberately ignore something you have in fact noticed',
    bilingualExplanation:
      'Görmezden gelmek is a decision not to see. Fark etmemek means you did not notice. Görmezden gelmek means you noticed and you look past it: a mistake, a person, a comment. It is one word-group, and gelmek is the part that conjugates: görmezden geldi.',
    pronunciation: 'gör-mez-den gel-MEK',
    exampleTurkish: 'Hatanın farkındaydı ama toplantıda görmezden geldi.',
    exampleEnglish: 'He knew about the mistake, but he ignored it in the meeting.',
    challengePrompt: 'She ignored the comment and went on with her story.',
    referenceAnswer: 'Yorumu görmezden gelip hikâyesine devam etti.',
    correctionGuidance:
      'Deliberate ignoring, then continuing. "Duymadı" means she did not hear it and is incorrect. Görmezden gelmek is the phrase to look for; kulak asmamak is a good alternative if the sentence is otherwise natural.',
  },
  {
    word: 'el atmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to step in and take something up, often something that was being neglected',
    bilingualExplanation:
      'El atmak is reaching in and getting to work. Bir işe müdahale edip onu ele almak. You el atarsın a messy drawer, a delayed project, a problem nobody owns. It is more energetic than başlamak. The job takes the dative: işe el atmak.',
    pronunciation: 'el at-MAK',
    exampleTurkish: 'Mutfak aylardır dağınıktı, sonunda annem el attı.',
    exampleEnglish: 'The kitchen had been a mess for months; my mother finally took it on.',
    challengePrompt: 'Nobody was handling the complaint, so I stepped in.',
    referenceAnswer: 'Şikâyetle kimse ilgilenmeyince ben el attım.',
    correctionGuidance:
      'Stepping into a neglected complaint is the meaning. "Şikâyet ettim" is the opposite role. El atmak or ele almak can be correct. The dative is natural: şikâyete el atmak.',
  },
  {
    word: 'yadırgamak',
    partOfSpeech: 'verb',
    englishMeaning: 'to find something strange because you are not used to it',
    bilingualExplanation:
      'Yadırgamak is the opposite of feeling at home. Bir şeyi alışık olmadığın için tuhaf bulmak. A new city, a formal you, or a silence can be yadırganır. Alışmak is settling in. Yadırgamak is the first, uncomfortable look.',
    pronunciation: 'ya-dır-ga-MAK',
    exampleTurkish: 'Küçük kasabada herkesin birbirini tanımasını başta yadırgadım.',
    exampleEnglish: 'At first I found it strange that everyone in the small town knew each other.',
    challengePrompt: 'She found it odd that nobody locked their doors.',
    referenceAnswer: 'Kimsenin kapısını kilitlememesini yadırgadı.',
    correctionGuidance:
      'The oddness of unlocked doors is the target. "Korktu" is a different feeling. Yadırgamak should appear; tuhaf bulmak is partial unless the not-being-used-to it is clear.',
  },
  {
    word: 'katlanmak',
    partOfSpeech: 'verb',
    englishMeaning: 'to put up with something unpleasant',
    bilingualExplanation:
      'Katlanmak is enduring what you would rather not. Hoşlanmadığın bir şeye dayanmak. You katlanırsın noise, a rude relative, a long wait. Dayanmak is physical or moral strength. Katlanmak adds "I am bearing this, not enjoying it". It takes the dative: gürültüye katlanmak.',
    pronunciation: 'kat-lan-MAK',
    exampleTurkish: 'Komşunun gece çalışmasına bir süre katlandık, sonra konuştuk.',
    exampleEnglish: 'We put up with the neighbor working at night for a while, then we talked.',
    challengePrompt: 'I cannot put up with this heat any longer.',
    referenceAnswer: 'Bu sıcağa daha fazla katlanamıyorum.',
    correctionGuidance:
      'Inability to endure the heat. "Sıcak sevmiyorum" is only partial. Katlanmak takes the dative: sıcağa katlanmak.',
  },
  {
    word: 'özenmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to take special care, to do something with attention to detail',
    bilingualExplanation:
      'Özenmek is caring about the finish. Bir işi özenle, aceleye getirmeden yapmak. You özenirsin a meal, a gift, a sentence. Dikkat etmek is being careful not to err. Özenmek is wanting it to be well made. The noun is özen.',
    pronunciation: 'ö-zen-MEK',
    exampleTurkish: 'Misafir geleceği için sofraya özenmiş, her tabağı ayrı yerleştirmiş.',
    exampleEnglish: 'Because a guest was coming, she took care over the table and set each plate apart.',
    challengePrompt: 'He took real care with the letter and rewrote it twice.',
    referenceAnswer: 'Mektuba özenip onu iki kez baştan yazdı.',
    correctionGuidance:
      'Care and rewriting both belong. "Mektup yazdı" is incomplete. Özenmek or özen göstermek can be correct.',
  },
  {
    word: 'yüzüstü bırakmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to leave someone or a job stranded, to abandon it halfway',
    bilingualExplanation:
      'Yüzüstü bırakmak is dropping something while it still needs you. Yarım bırakıp gitmek, ortada bırakmak. You can yüzüstü bırak a friend who is waiting, or a repair you started. Bırakmak alone can be neutral. Yüzüstü bırakmak blames the leaving.',
    pronunciation: 'yü-züs-tü bı-rak-MAK',
    exampleTurkish: 'Projeyi teslim gününden bir hafta önce yüzüstü bıraktı.',
    exampleEnglish: 'He abandoned the project a week before it was due.',
    challengePrompt: 'They left us stranded at the station and did not come back.',
    referenceAnswer: 'Bizi istasyonda yüzüstü bırakıp geri dönmediler.',
    correctionGuidance:
      'Abandonment, not a simple goodbye. "Gittiler" is incorrect. Yüzüstü bırakmak is the phrase to look for.',
  },
  {
    word: 'savuşturmak',
    partOfSpeech: 'verb',
    englishMeaning: 'to dodge a question, a problem, or a blow and get past it',
    bilingualExplanation:
      'Savuşturmak is slipping out of something that was coming at you. Bir soruyu, tehlikeyi ya da isteği üzerinden atlatmak. Geçiştirmek waves a thing through. Savuşturmak is more active: you fend it off. A crisis can be savuşturulur, and so can an awkward question.',
    pronunciation: 'sa-vuş-tur-MAK',
    exampleTurkish: 'Eleştiriyi şakaya çevirip savuşturdu.',
    exampleEnglish: 'He turned the criticism into a joke and dodged it.',
    challengePrompt: 'She managed to fend off the extra work her manager tried to give her.',
    referenceAnswer: 'Müdürünün vermeye çalıştığı ek işi savuşturdu.',
    correctionGuidance:
      'She avoids taking the work, she does not finish it. "İşi yaptı" is the opposite. Savuşturmak should be in the sentence.',
  },
  {
    word: 'boyun eğmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to give in, to submit after resisting',
    bilingualExplanation:
      'Boyun eğmek is bending the neck. Direndikten sonra kabul etmek, teslim olmak. You boyun eğersin pressure, a rule, or a person with power. Kabul etmek can be willing. Boyun eğmek says the will was pushed down. It takes the dative: karara boyun eğmek.',
    pronunciation: 'bo-yun eğ-MEK',
    exampleTurkish: 'Uzun tartışmadan sonra aile baskısına boyun eğdi.',
    exampleEnglish: 'After a long argument she gave in to the family pressure.',
    challengePrompt: 'He refused for weeks, then finally gave in to the doctor’s advice.',
    referenceAnswer: 'Haftalarca direndi, sonunda doktorun öğüdüne boyun eğdi.',
    correctionGuidance:
      'There should be resistance first, then surrender. "Kabul etti" is partial if the earlier refusal disappears. Boyun eğmek takes the dative.',
  },
  {
    word: 'benimsemek',
    partOfSpeech: 'verb',
    englishMeaning: 'to take an idea, a habit, or a person on as your own',
    bilingualExplanation:
      'Benimsemek is making something yours. Bir fikri, alışkanlığı ya da insanı kendinden saymak. Kabul etmek is agreeing. Benimsemek goes further: you live with it. A city, a custom, or a child can be benimsenir.',
    pronunciation: 'be-nim-se-MEK',
    exampleTurkish: 'Yeni ülkenin yemek saatlerini çabuk benimsedi.',
    exampleEnglish: 'She quickly made the new country’s mealtimes her own.',
    challengePrompt: 'The team never really took the new rule on as theirs.',
    referenceAnswer: 'Ekip yeni kuralı hiçbir zaman tam olarak benimsemedi.',
    correctionGuidance:
      'Not merely hearing the rule. "Kuralı duydu" is incorrect. Benimsemek is the verb to look for; kabul etmek is only partial.',
  },
  {
    word: 'ürkmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to be startled or shy away from something unsettling',
    bilingualExplanation:
      'Ürkmek is a small flinch. Birden çekinmek, ürperip geri durmak. A loud noise, a dark street, or too much attention can make you ürk. Korkmak is fuller fear. Ürkmek is the first step back. Ürkütmek is causing that flinch.',
    pronunciation: 'ürk-MEK',
    exampleTurkish: 'Kapı aniden çalınınca çocuk ürktü.',
    exampleEnglish: 'The child startled when the door rang all at once.',
    challengePrompt: 'She shied away from speaking in front of so many people.',
    referenceAnswer: 'Bu kadar çok kişinin önünde konuşmaktan ürktü.',
    correctionGuidance:
      'A flinch, not panic. "Bayılacak gibi oldu" is too strong. Ürkmek or ürkütmek can be correct depending on who causes the feeling.',
  },
  {
    word: 'buruk',
    partOfSpeech: 'adjective',
    englishMeaning: 'bitter in taste, or a feeling that has a sour edge',
    bilingualExplanation:
      'Buruk describes a taste and a mood. Tadı kekre, içi buruktur. A memory, a smile, or a farewell can be buruk: not pure sadness, something that puckers. Acı is sharper pain. Buruk is the aftertaste.',
    pronunciation: 'bu-RUK',
    exampleTurkish: 'Vedalaşırken gülümsemesi buruktu.',
    exampleEnglish: 'As they said goodbye, her smile had a bitter edge.',
    challengePrompt: 'The victory left him with a bitter feeling he could not explain.',
    referenceAnswer: 'Zafer ona açıklayamadığı buruk bir his bıraktı.',
    correctionGuidance:
      'A sour aftertaste, not rage. "Kızgındı" is incorrect. Buruk should describe the feeling. Accept buruk bir sevinç only if the sentence shows the edge, not pure joy.',
  },
  {
    word: 'tasasız',
    partOfSpeech: 'adjective',
    englishMeaning: 'free of worry, light in a way that can be carefree or careless',
    bilingualExplanation:
      'Tasasız is having no tasa, no worry sitting on you. Kaygısız, derdi yokmuş gibi. It can be a compliment (she slept tasasız) or a mild criticism (he spends money tasasız). Rahat is broader. Tasasız is specifically the absence of worry.',
    pronunciation: 'ta-sa-SIZ',
    exampleTurkish: 'Sınavdan sonra ilk kez tasasız uyudu.',
    exampleEnglish: 'After the exam she slept free of worry for the first time.',
    challengePrompt: 'He talks about money as if he had no worries at all.',
    referenceAnswer: 'Paradan tasasızmış gibi söz ediyor.',
    correctionGuidance:
      'The lack of worry is the point. "Mutlu" is only partial. Tasasız or kaygısız can be correct.',
  },
  {
    word: 'ayıplamak',
    partOfSpeech: 'verb',
    englishMeaning: 'to judge someone’s behavior as improper',
    bilingualExplanation:
      'Ayıplamak is a social verdict. Bir davranışı yakışıksız bulup kınamak. You ayıplarsın lateness, loud laughter, or how someone dresses. Eleştirmek can be about work. Ayıplamak is about what "people" consider unbecoming. The noun is ayıp.',
    pronunciation: 'a-yıp-la-MAK',
    exampleTurkish: 'Yaşlı adam, sofrada telefonla konuşmasını ayıpladı.',
    exampleEnglish: 'The old man judged it improper that he talked on the phone at the table.',
    challengePrompt: 'They thought it was shameful that she traveled alone.',
    referenceAnswer: 'Yalnız seyahat etmesini ayıpladılar.',
    correctionGuidance:
      'Moral disapproval, not a legal complaint. "Kızdılar" is partial. Ayıplamak should be the verb.',
  },
  {
    word: 'sürüklenmek',
    partOfSpeech: 'verb',
    englishMeaning: 'to be carried along by events, without really steering',
    bilingualExplanation:
      'Sürüklenmek is being pulled. Olayların seni götürmesi, iradenin zayıf kalması. A current sürükler a boat. A busy week can sürükle you from meeting to meeting. Sürüklemek is doing the pulling. Sürüklenmek is being the one pulled.',
    pronunciation: 'sü-rük-len-MEK',
    exampleTurkish: 'O yıl işler o kadar yoğundu ki günlerin içinde sürüklendim.',
    exampleEnglish: 'That year work was so heavy that I was carried along inside the days.',
    challengePrompt: 'She felt she was being dragged from one obligation to the next.',
    referenceAnswer: 'Bir yükümlülükten diğerine sürüklendiğini hissediyordu.',
    correctionGuidance:
      'She is not choosing the pace. "Çok çalıştı" is only partial. Sürüklenmek is the passive to look for.',
  },
  {
    word: 'hatırına gelmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to occur to you, to come to mind',
    bilingualExplanation:
      'Hatırına gelmek is a thought arriving. Aklına gelmek is the everyday twin. Hatırına gelmek can feel a little warmer, as if the thought visits you. You do not fetch it; it comes. The possessor is the person: benim hatırıma geldi.',
    pronunciation: 'ha-tı-rı-na gel-MEK',
    exampleTurkish: 'Tam çıkarken anahtarı almadığım hatırıma geldi.',
    exampleEnglish: 'Just as I was leaving, it occurred to me that I had not taken the key.',
    challengePrompt: 'It only occurred to him later that he had forgotten her birthday.',
    referenceAnswer: 'Doğum gününü unuttuğu ancak sonradan hatırına geldi.',
    correctionGuidance:
      'The thought arrives late. "Unuttu" alone is incomplete. Hatırına gelmek or aklına gelmek can both be correct.',
  },
  {
    word: 'gözden kaçmak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to escape notice, to be missed by the eye',
    bilingualExplanation:
      'Gözden kaçmak is slipping past attention. Fark edilmemek, bakılırken görülmemek. A typo, a person at the back, a small invoice can gözden kaçmak. Unutmak is a failure of memory. Gözden kaçmak is a failure of noticing. It is often accidental.',
    pronunciation: 'göz-den kaç-MAK',
    exampleTurkish: 'İsimdeki harf hatası herkesin gözünden kaçmış.',
    exampleEnglish: 'The wrong letter in the name had escaped everyone’s notice.',
    challengePrompt: 'A small crack in the cup escaped my notice.',
    referenceAnswer: 'Fincandaki küçük çatlak gözümden kaçmış.',
    correctionGuidance:
      'Not noticing, not forgetting a fact you knew. "Unuttum" is only partial. Gözden kaçmak or gözümden kaçmak is the phrase.',
  },
  {
    word: 'hakkını vermek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to do justice to something, to give it the care or praise it deserves',
    bilingualExplanation:
      'Hakkını vermek is giving a thing its due. Bir yemeği, bir işi ya da bir insanı layık olduğu kadar iyi yapmak ya da anlatmak. You hakkını verirsin a song by singing it well, or a city by not describing it in a rush. It is praise and effort together.',
    pronunciation: 'hak-kı-nı ver-MEK',
    exampleTurkish: 'Bu tarifi ancak yavaş pişirirsen hakkını vermiş olursun.',
    exampleEnglish: 'You only do this recipe justice if you cook it slowly.',
    challengePrompt: 'A short summary cannot do justice to the book.',
    referenceAnswer: 'Kısa bir özet kitabın hakkını veremez.',
    correctionGuidance:
      'The summary is too small for the book. "Kitap uzun" is incorrect. Hakkını vermek should appear, usually in the negative here.',
  },
  {
    word: 'kulak asmamak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to pay no heed, to refuse to listen',
    bilingualExplanation:
      'Kulak asmamak is not giving your ear. Söyleneni dinlememek, üstünde durmamak. You kulak asmazsın gossip, a warning, or advice you have decided against. Duymamak means the sound did not reach you. Kulak asmamak means it reached you and you set it aside.',
    pronunciation: 'ku-lak as-ma-MAK',
    exampleTurkish: 'Herkes riski anlatmasına rağmen kulak asmadı.',
    exampleEnglish: 'Even though everyone explained the risk, he paid no heed.',
    challengePrompt: 'She refused to listen to the rumors and kept working.',
    referenceAnswer: 'Dedikodulara kulak asmayıp çalışmaya devam etti.',
    correctionGuidance:
      'She hears the rumors and declines them. "Duymadı" is incorrect. Kulak asmamak is the phrase; görmezden gelmek is a near alternative if the sentence is natural.',
  },
  {
    word: 'ağırdan almak',
    partOfSpeech: 'phrase',
    englishMeaning: 'to go about something slowly, often on purpose',
    bilingualExplanation:
      'Ağırdan almak is taking the slow gear. Bir işi acele etmeden, bazen bilerek yavaş yürütmek. Savsaklamak judges you for letting it slide. Ağırdan almak can be wise (do not rush the decision) or stalling. The pace is the meaning.',
    pronunciation: 'a-ğır-dan al-MAK',
    exampleTurkish: 'Cevabı hemen vermedi, ağırdan aldı.',
    exampleEnglish: 'He did not answer at once; he took it slowly.',
    challengePrompt: 'Let us not rush the move; we should take our time.',
    referenceAnswer: 'Taşınmayı acele etmeyelim, ağırdan alalım.',
    correctionGuidance:
      'A chosen slow pace. "Unuttuk" is incorrect. Ağırdan almak should be the phrase. Acele etmemek alone is partial.',
  },
  {
    word: 'içten',
    partOfSpeech: 'adjective',
    englishMeaning: 'sincere, coming from the inside rather than from politeness',
    bilingualExplanation:
      'İçten describes a feeling that is not performed. Samimi, gösterişsiz. A thank-you, a smile, or an apology can be içten. Kibar can be only manners. İçten says the manners and the feeling match. The adverb is içtenlikle.',
    pronunciation: 'iç-TEN',
    exampleTurkish: 'Teşekkürü o kadar içtendi ki kimse kuşkulanmadı.',
    exampleEnglish: 'Her thanks were so sincere that nobody doubted them.',
    challengePrompt: 'He offered a sincere apology, not a polite formula.',
    referenceAnswer: 'Kibarca bir cümle değil, içten bir özür diledi.',
    correctionGuidance:
      'Sincerity against empty politeness. "Özür diledi" is partial if the contrast disappears. İçten or içtenlikle should mark the apology.',
  },
  {
    word: 'göze gelmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to catch someone’s eye, often someone’s favorable attention',
    bilingualExplanation:
      'Göze gelmek is arriving in a person’s sight in a way that matters. Göze batmak is being conspicuous and usually annoying. Göze girmek is winning favor. Göze gelmek is being noticed, often by someone whose opinion counts: hocanın gözüne gelmek. The dative person is common.',
    pronunciation: 'gö-ze gel-MEK',
    exampleTurkish: 'Sessiz çalışması hocanın gözüne geldi.',
    exampleEnglish: 'Her quiet work caught the teacher’s eye.',
    challengePrompt: 'The careful report caught the director’s attention.',
    referenceAnswer: 'Özenli rapor müdürün gözüne geldi.',
    correctionGuidance:
      'Noticed with some approval, not mocked. Göze batmak would be the annoying kind of notice and is only partial here. Göze gelmek is the phrase.',
  },
  {
    word: 'elinden gelmek',
    partOfSpeech: 'phrase',
    englishMeaning: 'to be within what you are able to do',
    bilingualExplanation:
      'Elinden gelmek measures ability, not mood. Yapabildiğin kadar. Elinden geleni yapmak is doing everything you can. Elinden gelmemek is being unable, not unwilling. İstememek is refusal. Elinden gelmemek is a limit.',
    pronunciation: 'e-lin-den gel-MEK',
    exampleTurkish: 'Yardımcı olmak istedim ama o gün elimden bir şey gelmedi.',
    exampleEnglish: 'I wanted to help, but that day I was not able to do anything.',
    challengePrompt: 'She does everything she can for her students.',
    referenceAnswer: 'Öğrencileri için elinden geleni yapıyor.',
    correctionGuidance:
      'Effort up to her limit. "Öğrencilerini seviyor" misses the effort. Elinden geleni yapmak is the set phrase and should be accepted.',
  },
];
