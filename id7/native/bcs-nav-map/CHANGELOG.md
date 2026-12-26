# Changelog

## BCS NAV 1.8.41 (bcs-nav-map 0.21.21, bcs-nav-d 0.11.35, bcs-nav-render 0.10.1)

- The album picture see-through: 60 % of the map shows through it (30 % before), and 45 % behind the title and the time (8 % before,
  which looked solid). The artist's name lighter, so it still reads. Not tested on a car yet.

## BCS NAV 1.8.39 (bcs-nav-map 0.21.21, bcs-nav-d 0.11.34, bcs-nav-render 0.10.1)

- CarPlay's map on the cluster dark. The iPhone draws that map itself and does not take the centre screen's day or night for it, so it
  could stay white beside a dark centre screen. BCS NAV now tells the iPhone the cluster's own colours, when it connects and at once
  when they change: Dark (as set from the start), Auto (with the car's day and night) or Light, on the page "Gauges & map". Needs
  one restart of the head unit after the update. Where the car's CarPlay library is not recognised nothing is changed and the choice
  is greyed; "Send logs to BCS" says why. From Robert Nisipeanu's waze-on-cluster 0.17.0 (his "Cluster map colours").
- The album picture with Android Auto: a car lists many Bluetooth and USB players and only 10 are watched; Android Auto's came after
  them and could be left out, so its picture was never asked for. It now comes right after CarPlay's, and is asked also while no
  player says that it plays. A picture the playing player names is not taken away by the media menu's "none".
- 1.8.36 (waits for BCS CLUSTER's start animation) is in this build too.
- Not tested on a car. Whether every map app on the iPhone follows the cluster's colours, and whether Android Auto gives the car a
  picture at all, only the car can tell.

## BCS NAV 1.8.34 (bcs-nav-map 0.21.20, bcs-nav-d 0.11.31, bcs-nav-render 0.10.1)

- The turn card only while a route runs. After the engine's start the car's route box can hold an instruction with nothing guiding, and the
  card showed it; now the box counts only while the navigation or the phone says it guides (a car that never says: after 30 s). An
  instruction with no turn, distance or road shows no card, and Waze's card counts from its first reading with a distance or arrival time.
- The left speed and the right side sooner after the engine's start: until the BCS NAV app is started by the head unit (it starts apps
  last), a small helper (bcs-nav-d early.js) reads the same values and shows the page used last; it ends once the app is there. The log
  and the status say how many seconds after the head unit's start the map, the values, the sides and the app came.
- The album picture 70 % visible, the map showing through; its dark foot behind the title and the time a little more, so they read. Not tested on a car yet.

## BCS NAV 1.8.33 (bcs-nav-map 0.21.19, bcs-nav-d 0.11.30, bcs-nav-render 0.10.1)

- Beside BCS CLUSTER's gauges on the HUD (BCS CLUSTER 1.6.6): the turn card and the arrival time small, in one row in the bottom right corner
  under them. A card with lanes, an exit's sign or a road in several lines stands above the time instead, and BCS CLUSTER takes its
  coolant temperature away from there meanwhile. "Turn card & ETA on the HUD" off: the gauges alone. BCS CLUSTER off: ours full size again,
  where they were. The HUD's size setting makes them smaller here too; its place does not count beside the gauges.
- With the phone's map on the HUD: it waits under BCS CLUSTER's gauges and is back when they go. Not tested on a car yet.

## BCS NAV 1.8.32 (bcs-nav-map 0.21.19, bcs-nav-d 0.11.29, bcs-nav-render 0.10.1)

- The left speed and the right info whenever BCS CLUSTER does not show. BCS CLUSTER keeps its picture loaded while it is not on the
  display, and with it bcs-nav-render had no room (96 layers) for all of ours: parts were refused and stayed away until the next
  start. Refused parts are now made again, with only what shows kept in the renderer; the next page is made ahead again once there is room.
- BCS CLUSTER saying it is on while none of its gauges is on the display for 8 s (loading, refused, stopped): ours come up until it shows.
- Test car: no Public / DEV switch any more. BCS NAV DEV installed: DEV runs; removed: the public BCS NAV is back.
  Not tested on a car yet.

## BCS NAV 1.8.31 (bcs-nav-map 0.21.19, bcs-nav-d 0.11.28, bcs-nav-render 0.10.1)

- While BCS CLUSTER (1.6.4 and later) draws the cluster, BCS NAV takes its own gauges off: the speed, the right side's pages and
  their fonts and pictures leave the renderer's memory, and the app stops sending readings. The map, the turn cards and the
  arrival time stay, on the cluster and the HUD. They come back by themselves when BCS CLUSTER is off, closed or silent for 6 s.
  Not tested on a car yet.

## BCS NAV 1.8.30 (bcs-nav-map 0.21.19, bcs-nav-d 0.11.27, bcs-nav-render 0.10.1)

- Google Maps' distance left, CarPlay and Android Auto: the navigation's arrival message is now searched for the distance
  as text with its unit ("18", kilometres), the way the navigation sends every other distance. It was read as a plain
  number of metres, which never fits such a text, so it was always dropped.
- The distance left no longer needs the arrival time: it shows also while that is missing or does not fit the car's clock.
- CarPlay: with no arrival line from the navigation, the time left and the arrival time are the iPhone's own.
- When the destination is the next event, its distance is the distance left.
- The log says what was found ("BCS distance left: text ...").
- 1.8.28 and 1.8.29 are in this build too.
- Not tested on a car. That the arrival message has the distance as text is concluded from the navigation's other
  messages, not seen in a log from a car: if it is still missing, "Send logs to BCS" while a route runs shows it.

## BCS NAV 1.8.29 (bcs-nav-map 0.21.18, bcs-nav-d 0.11.26, bcs-nav-render 0.10.1)

- The album picture with Android Auto: while the Media page has no picture, the playing player's own metadata is read
  again too, not only BMW's media menu, which can say "none" while the player names a picture later. When the player's
  picture file cannot be read, the status page says so instead of only "the car says this track has none".
- "Send logs to BCS" now lists what each media player sends (which fields and sizes; no titles, no file names).
- 1.8.28 (Waze's lanes and exit sign, Google Maps' distance left) is in this build too.
- Not tested on a car. Whether Android Auto's Spotify gives the car any picture is not known yet: the log will tell.

## BCS NAV 1.8.28 (bcs-nav-map 0.21.18, bcs-nav-d 0.11.26, bcs-nav-render 0.10.1)

- Waze's lane arrows, on the cluster's card and the HUD: which lanes to take bright, the others dim. Up to 1.8.27 they
  were looked for in a grey row under Waze's black card; a photo of the car (2026-12-22) shows Waze draws them inside
  the card, under the road's name, so they were never found (src/hud_maparrow.h read_card_lanes). They are no longer
  taken for a line of the road's name either.
- The exit's sign: the card's last row, under its thin line ("to Seremban / Petaling Jaya ..."), under the lanes.
- Google Maps (and Apple Maps) with CarPlay: the distance left on the arrival line. It was only guessed at in the
  navigation's own message, where Google Maps' showed none; it is now the phone's (iAP2 distanceRemaining, a datagram of
  its own from the hook in carplay). When the phone gives none, the arrival box on the centre screen is read instead and
  counted down by the car's speed.
- Google Maps' lanes and sign: read off the centre screen the same way, while its card is on it.
- With lanes or a sign on the card the road's name takes two lines at most.
- Not tested on a car. The lanes were tested on that photo, straightened; the sign's words on a drawn row (the photo is
  too soft to read); the distance left with made-up messages in the SDK's layout. No picture of Google Maps' card with
  lanes was at hand: whether it is laid out like Waze's is not known. Lanes and sign show only while the phone's map is
  on the centre screen: the phone is not known to keep sending that picture when CarPlay is hidden.

## BCS NAV 1.8.27 (bcs-nav-map 0.21.17, bcs-nav-d 0.11.25, bcs-nav-render 0.10.1)

- The Media page (Full size, right side): the song, not its album. CarPlay's Spotify gives the car's media lines as
  album and artist only, the song's title elsewhere (the media main menu). BCS NAV showed the album as the song
  ("Ruby / JENNIE" while "ZEN" played), and as the album stays the same for all its songs it never saw the next song,
  so it never asked for its picture either. It now shows the song and the artist, and sees each new song by its title
  or the car's track number. With no song named anywhere it shows the artist, never the album as a song.
- The album picture: kept when the car sends "no picture" between two songs of the same album and then does not send
  the same picture again (it went after 5 s). Another album's song still loses the old picture.
- The album picture: one that came in pieces and stopped halfway is given up after 3 s, so asking again can bring it;
  until now it blocked every later try and the page stayed without a picture.
- While the Media page is up and has no picture, it asks the car again every 4 s, 6 times a song at most; the media
  text is read again every 8 s, in case the car's own messages were missed. Small reads, nothing sent to the car.
- 1.8.24 to 1.8.26 (Waze's arrival line, Waze's roundabouts, Google Maps' turn distance and ETA) are in this build too.
- Not tested on a car. Reproduced and tested with the car's message shapes in kit/tools/test_nav_right.js. Why some
  cars had no picture at all is not certain from the photo: if it is still missing, the app's status page line
  "album picture:" says why.

## BCS NAV 1.8.26 (bcs-nav-map 0.21.17, bcs-nav-d 0.11.25, bcs-nav-render 0.10.1)

- Google Maps (CarPlay): the distance to the turn follows the phone. Google Maps sends the distance as text with a
  turn's first update and then only in metres; the card kept the first text, so it never counted down. It now follows
  whichever came last ("600 m", "450 m", "50 m"; "1.2 km"; ft and mi where the phone uses them).
- The arrival line of Google Maps, Apple Maps and BMW's own route: the navigation sends it only when it changes (none
  while the car stands, sometimes none for minutes), so the time left and the distance left stood still. Between its
  updates the time left now counts down by the clock and the distance left by the car's speed; each new value from
  the navigation is shown as it comes. The arrival time is the navigation's.
- 1.8.24 (Waze's arrival line kept with CarPlay hidden) and 1.8.25 (Waze's roundabouts by their exit number) are in
  this build too.
- Not tested on a car. That Google Maps sends the metres alone is read from the symptom ("shows, but never updates"):
  the hook's decoding of both was tested with made-up datagrams only.

## BCS NAV 1.8.25 (bcs-nav-map 0.21.16, bcs-nav-d 0.11.24, bcs-nav-render 0.10.1)

- Waze's roundabouts: our card shows the ring with the exit's number in it, as Waze writes it (1, 2, 3, 4 ...), and
  "1st exit", "2nd exit" ... on the road line, on the cluster and the HUD. Up to 1.8.24 the card drew an exit arm whose
  direction was guessed from the ink round Waze's ring, and on the car it pointed the wrong way (2026-12-21). That arm
  is never drawn for Waze now; a ring whose number is not read shows the plain ring.
- BMW's own guidance (hud_bmw = 1) gets the roundabout by its exit's number too.
- 1.8.24's arrival line kept while CarPlay is hidden is in this build as well.
- Not tested on a car. The number inside our ring was checked on the card preview only; how often Waze's number is read
  off the centre screen is as before (its digits are read with the car's templates; a test with other digits reads none).

## BCS NAV 1.8.24 (bcs-nav-map 0.21.15, bcs-nav-d 0.11.23, bcs-nav-render 0.10.1)

- Waze's arrival time on the cluster and the HUD for the whole route, also while CarPlay is off the centre screen
  (BMW's menus open). Up to 1.8.23 it went with the held turn: 10 s after Waze's card left at the latest, or as soon as
  the held turn was passed. Now the arrival time stays as Waze last showed it, the time left counts down by the clock
  and the distance left by the car's speed (src/waze_trip.h). Each time CarPlay is in front again, Waze's own numbers
  take over.
- While CarPlay is hidden and no turn is known (the held turn passed, the map's arrow gives none), the card shows
  "Follow the route", straight on, with the arrival line, instead of nothing.
- It ends on arrival (Waze's destination card goes), when the time left is 2 min past zero, when the distance left is
  used up, when CarPlay disconnects, when Waze's route is gone from the cluster map for 20 s, or 4 h after Waze's card
  was last seen (hud_trip_max_min; 0 turns it off: as 1.8.23).
- Not tested on a car. The route-gone check uses the route traced on the cluster map, measured on night frames only:
  in daylight it may not see the route, and the arrival line then ends 20 s after CarPlay is hidden, as before. A route
  cancelled while CarPlay is hidden, where the route is not seen, keeps "Follow the route" until the time left runs out.
- The next turn's distance while CarPlay is hidden is still the held turn's countdown; turns after it are not known
  (Waze sends CarPlay no guidance). The log line "carplay streams" (every 10 s) tells whether the phone keeps sending
  the centre screen while CarPlay is hidden: if it does, a later build can read Waze's card from it.

## BCS NAV 1.8.23 (bcs-nav-map 0.21.14, bcs-nav-d 0.11.22, bcs-nav-render 0.10.1)

- The Gear page: the gear and the line alone; the word under it (DRIVE, PARK ...) is gone.
- Not tested on a car.

## BCS NAV 1.8.22 (bcs-nav-map 0.21.14, bcs-nav-d 0.11.21, bcs-nav-render 0.10.1)

- The gauges in comfort: red-orange (orange in 1.8.21). Sport's red and eco's blue unchanged.
- Not tested on a car.

## BCS NAV 1.8.21 (bcs-nav-map 0.21.14, bcs-nav-d 0.11.20, bcs-nav-render 0.10.1)

- With the Power page at the right, the left side is a gauge too (Full size): the speed's bar, the right ones' mirror image
  and a little bigger, 0-330 km/h, with the speed, the gear (D1, S3, M2 ...) and the driving mode beside it.
- The bars' colour follows the driving mode, fading over: comfort orange, sport red, eco blue.
- The app: "Gauges": the speed's unit (km/h, mph; everywhere BCS NAV shows it), the speed gauge's top, the hp bar's top.
- Not tested on a car. Not in ACC, where the phone's map is in the left dial.

## BCS NAV 1.8.20 (bcs-nav-map 0.21.14, bcs-nav-d 0.11.19, bcs-nav-render 0.10.1)

- Average consumption, range and total mileage: the units after the numbers again, not on them. Since 1.8.18 a page is
  dropped when left and made again, but where its units stood was remembered, so they were not put in place the second
  time. The same for the power page's and the front and rear right tyres' degree signs.
- The right side: a new page, Gear (after Consumption; BC button or the app's "Right side"): P, R, N, D1-D8, S1-S8, M1-M8,
  the speed's mirror image: the same squared digits, the thin line under it, and the word (DRIVE, SPORT, MANUAL ...).
- Not tested on a car. The gear shows "--" until the car first says it; the raw gearbox values go into the log.

## BCS NAV 1.8.19 (bcs-nav-map 0.21.14, bcs-nav-d 0.11.18, bcs-nav-render 0.10.1)

- Waze's time left and distance left on long trips: from an hour on Waze writes "2:38 hrs", which was not read, and
  the km went with it. Both read now ("2 h 38", "249 km"); the km also when the time left is not read.
- Turn off: the cluster went back to BMW's for 2-3 s and then the phone's map came back (the patched CarPlay kept
  sending it). Turning off now also takes the CarPlay and Android Auto map patches off at once (CarPlay restarts as it
  ships; the phone reconnects within seconds); turning on puts back the ones that were on.
- HUD: the row under Waze's card (its lane arrows, or "and then" and the turn after) copied under the road on the HUD's
  card, as Waze shows it: the lanes to take white, the others grey. Only while Waze's card shows; Google Maps not yet.
- The right side: the page the BC button brings next is made ahead too (1.8.18 made it only when chosen, so it came
  slowly); two pages at most, still well under bcs-nav-render's 64 layers with the ETA.
- Not tested on a car. The lane row was tested only on a picture made to look like Waze's (no screen capture of it yet).

## BCS NAV 1.8.18 (bcs-nav-map 0.21.13, bcs-nav-d 0.11.17, bcs-nav-render 0.10.1)

- The ETA is back on the cluster and the HUD (gone since 1.8.16). bcs-nav-d made all five right-side pages ahead of time
  (1.8.14 power, tyres and media; 1.8.16 added G-force and trip): 67 layers with the speed and the cards, past
  bcs-nav-render's 64 a client, so the ETA strip and the HUD's arrival line, made last, were refused. Now only the page
  the driver has is made ahead; another page is made when chosen and the one left is dropped (about 23 layers in all).
- Not tested on a car. Choosing another right-side page now builds it then (a moment), instead of having it ready.

## BCS NAV 1.8.17 (bcs-nav-map 0.21.13, bcs-nav-d 0.11.16, bcs-nav-render 0.10.1)

- The right side: the total mileage whole (its sixth digit was cut off).
- The power page's bars and the G-force dot follow the car sooner: no more trailing for a second after idling or cruising;
  the bars' movements reach the cluster together. The log says when their pictures come late.

## BCS NAV 1.8.16 (bcs-nav-map 0.21.13, bcs-nav-d 0.11.15, bcs-nav-render 0.10.1)

- Size on the cluster: Standard, Full, ACC. ACC: the phone's map, turn card, arrival line, speed and driving mode in the
  left dial, the middle BMW's own (its assistance view), our pages on the right.
- The right side: G-force (the force on the driver, and the most so far); average consumption, range and total mileage;
  empty. The app's "Right side" steps them too.
- What the driver chose (BC button or app) is kept within half a second and shown at the next start. The cluster's own
  change of selection as our map comes up no longer counts as a press.
- Not tested on a car.

## BCS NAV 1.8.15 (bcs-nav-map 0.21.13, bcs-nav-d 0.11.14)

- The cluster's M logo stays with a Waze route: Waze's turns are no longer passed on to BMW's navigation (hud_bmw 0),
  which put BMW's turn box in the logo's place. Our cards read Waze themselves, as before. BMW's own HUD arrow no longer
  shows Waze's turns; BCS NAV's HUD card does. One service less runs.
- Google Maps and Apple Maps: CarPlay itself tells BMW's navigation, so the box still takes the logo's place.
- Not tested on a car.

## BCS NAV 1.8.14 (bcs-nav-map 0.21.12, bcs-nav-d 0.11.13)

- The speed and the right side stand with the map: made and sent ahead, hidden, the cluster keeping the panel's scene
  loaded (preload). Until now they were made once the map showed, their 700 KB of words and pictures behind the map's
  own. Where the map is there first (the service just started), it is held to 15 a second for 2 s instead.
- The map's start is seen within a quarter second (a second before), and no speed from the car yet no longer keeps the
  driving mode and the right side away.
- The white line goes down evenly, and the bars between two readings: bcs-nav-d sends each place, up to 60 a second while
  something moves. The renderer's own animations play by the cluster's clock; with that ahead of the head unit's they
  were over as they began.
- Not tested on a car.

## BCS NAV 1.8.13 (bcs-nav-map 0.21.12, bcs-nav-d 0.11.12)

- Power page: the white line comes down in one even movement. A redraw while it fell (once a second at least) stopped it
  and started it again. The bars' movement between two readings follows how often the car sends them.
- The hp and rpm readouts stand in the middle under their bars, their units under them, clear of the scale's 0.
- The driving mode under the speed (COMFORT, COMFORT PLUS, SPORT, SPORT PLUS, ECO PRO, ADAPTIVE...), from FES's signal.
- The log has how often the car sends engine speed and torque, and each driving mode's number.
- Not tested on a car.

## BCS NAV 1.8.12 (bcs-nav-map 0.21.12, bcs-nav-d 0.11.11)

- Waze's destination no longer reads as a roundabout ("9th exit, Home"): the dark squares of its chequered disc run
  together on the screen and looked like a ring's hole, the pin over it like the exit. A ring's hole is now empty all the
  way round inside its edge. A roundabout with an arm as far off as the route's end is the destination too.
- The log has the icon a roundabout or the destination was read from.
- Not tested on a car.

## BCS NAV 1.8.11 (bcs-nav-map 0.21.11, bcs-nav-d 0.11.10)

- Power page: the four gauges show again. In 1.8.9 and 1.8.10 two of their shaders' names were ones the cluster's
  renderer keeps for itself, so it refused them and only the plain text was left.
- Not tested on a car.

## BCS NAV 1.8.10 (bcs-nav-map 0.21.11, bcs-nav-d 0.11.9)

- Power page: the scale's number the reading has reached turns white and grows by half, and goes back as the next one
  is reached; before, every number under the reading was white.
- The hp and rpm readouts are counted by the cluster's renderer with every picture, up and down, so they run instead of
  stepping. They stand right-aligned before their units.
- A new hp scale no longer makes the bar jump.
- Not tested on a car.

## BCS NAV 1.8.9 (bcs-nav-map 0.21.11, bcs-nav-d 0.11.8)

- Power page: the cluster's renderer draws the gauges and moves them itself, at the display's own rate, from one short
  message a reading (up to 25 a second). Before, the changed rows were sent as pixels, 8 to 16 times a second.
- The red bar is the reading now and drops at once; the white line and the number stay at the highest for a second, then
  come down to the bar.
- Horsepower and engine speed 40 px lower, in the middle of the dial.
- The map: up to 60 updates a second (30 before), so a phone's frame no longer waits for the next 30th; the phone's own
  rate is still the limit. The turn card's impulse: 60 a second.
- Not tested on a car.

## BCS NAV 1.8.8 (bcs-nav-map 0.21.10, bcs-nav-d 0.11.7)

- The road's name is on the turn card again: with Waze's card a few pixels off, its end was looked for in the text's first
  letters (or the road's sign), so no road was read at all. Waze's dot between road and direction is read as a comma.
- The turn card's plate is darker: the map's own names showed through its text.
- Full size's speed is 2 km/h less: it read 2 above the HUD. It is still worked out from the car's real speed.
- Power page: the hp bar stands next to the engine speed's; its top is the next hundred over the most the car has made
  (320: 400, 800: 900), 400 at least, or chosen in the app ("HP bar").
- Tyre page: the power page's digits, a new car from above, its tyres green, orange (over 10 % under the car's own target)
  or red (over 20 % under); the number too when low.
- HUD: the biggest size is the standard now (cars left at Standard change; a size chosen in the app stays); the turn and
  the arrival line stand 10 px lower.
- The log lists the power and torque names the head unit's software knows too.
- Not tested on a car.

## BCS NAV 1.8.7 (bcs-nav-map 0.21.9, bcs-nav-d 0.11.6)

- Waze's roundabout as CarPlay draws it (a ring in three arcs, the exit's number in it, no arm): read as a roundabout with
  its exit, on our card ("2nd exit") and for BMW's guidance; it showed as a plain arrow. Which way the exit goes is not on
  Waze's icon, so our card draws none.
- Rings and the destination are looked for a little further right: they were cut there.
- Not tested on a car.

## BCS NAV 1.8.6 (bcs-nav-map 0.21.8, bcs-nav-d 0.11.5)

- Power page, new: power and engine speed as two bars leaning right with their scales; oil and water temperature as two
  thin ones beside them. The temperature page is gone (its transmission temperature too): the BC button has media, power,
  tyres. Torque is no longer shown. A moving bar sends only the rows that changed.
- Waze in Chinese: the distance (米, 公里, also 公尺 and 千米) and the arrival box are read, and shown as m and km.
- Waze's destination: "Destination" and the place's name on our card; its icon (a chequered disc with a pin) in the tests.
- The log lists the speeds the head unit's software knows by name, to find the one BMW's dial shows.
- Not tested on a car.

## BCS NAV 1.8.5 (bcs-nav-map 0.21.7, bcs-nav-d 0.11.4)

- Waze's destination on the turn card and BMW's guidance: a chequered flag. Waze shows a map pin there, and the hole in
  any icon was taken for a roundabout's ring. A roundabout is now a ring with an arm leaving it; a round head with a
  point under it, or a chequered flag, is the destination.
- Passed while CarPlay is hidden, the destination is the end: no turn read off the map after it.
- Not tested on a car.

## BCS NAV 1.8.4 (the app alone; the tools as in 1.8.3)

- Power page: when the power or the torque drops, its number and bar stay at the highest reading for 1 second, then go
  down slowly (a whole bar in 4 seconds) to the reading. A reading over the shown one, standing or going down, takes it
  up again at once. A short peak between two pictures counts too.
- Not tested on a car.

## BCS NAV 1.8.3 (bcs-nav-map 0.21.6, bcs-nav-d 0.11.3; needs BCS TUBE 1.0.16, bcs-youtube-d 0.5.21)

- Media page: BCS TUBE's title, channel, time and picture. The car's media signals do not bring them (its sound goes
  through the car's generic player); BCS TUBE's service now gives them to BCS NAV's app directly, and to no other app.
- HUD: the turn against the right edge of what the windscreen shows, the arrival line in the bottom right corner beside
  BMW's speed; neither can be moved out of it at the right, and the turn's beat grows inwards.
- HUD with the phone's map: the map is black (no light) behind our words, and shows its middle 1.5 times as big, so the
  map's own road names can be read.
- BCS TUBE in full size: the same place and the same fade into the dials as the map, with the speed and the right side's
  pages (it was smaller, in a black box over the dials). A 16:9 picture is cut at its top and bottom to fill it.
- BCS TUBE's picture is sent much smaller (about 0.3 MB a frame, up to 2 MB before), without the black bars, and nothing of it is read
  while the car moves.
- "Cluster map: Error - too many video buffers on the display": hidden pictures of BCS TUBE kept the map off the
  cluster. They are dropped now, and the map asks again by itself after 2 s.
- Full size has one edge, the wide one.
- Not tested on a car.

## BCS NAV 1.8.2 (bcs-nav-map 0.21.5, bcs-nav-d 0.11.2)

- Media page: the album picture fills the dial's inside, cut along the same curve as the full-size map and fading into
  it; the title, artist and time bigger, at its darkened foot.
- Waze: a road name in two to four lines is read whole, and drawn whole on the cluster's card and the HUD's (both as
  high as it needs). The card is found where it stands when a menu or a banner pushes it down the screen.
- The distance left (km) beside the arrival time and the time left, from Waze's arrival box. On the cluster these are
  at the map's foot, on the HUD on a line of their own under the road.
- Power and tyre pages about half as big again; hp above, torque under it. Temperatures in the same bold squared digits, each with its symbol and
  its name.
- Full size's speed as BMW's dial and HUD show it (a little above the real speed it showed), and drawn as soon as the
  car sends it.
- HUD: the card stands above BMW's speed and cannot be moved onto it; its arrow, distance and arrival time are in
  colour again (blue, the arrow and distance amber within 300 m, red within 100 m).

## BCS NAV 1.8.1 (bcs-nav-d 0.11.1)

- Album picture missing on the media page: one that comes in pieces was thrown away when the app asked for it again
  meanwhile. Its pieces now count in any order; it is asked for once more when the page comes up.
- A track without a picture shows a note tile; the app's status says why there is none ("Album picture: ...").

## BCS NAV 1.8.0 (bcs-nav-d 0.11.0)

- Full size's right side: four pages, the BC button the next: media (album picture, title, artist, time), power
  (crankshaft torque and the power it makes, as slanted bars), oil / coolant / transmission temperature, tyre pressures
  and temperatures. They replace 1.5.0's copies of the cluster's on-board computer pages.
- The oil read 48 C too high (the car sends + 48).
- Reading only: the signals' decoding and the media reader are Cockpit+'s (Hyperionism/idrive7-cockpit-plus).

## BCS NAV 1.7.0 (bcs-nav-map 0.21.4, bcs-nav-d 0.10.0)

- HUD: the turn, the road and the arrival time in one small card without a frame, in the bottom right corner beside
  BMW's speed (x 364-676, y 298-354 of 800x480, measured on the car's photo). It was 107 px high over the road ahead,
  its arrival strip cut at the right.
- Waze's road name: "Jalan" was read as "JaIan" (l, I and i are now told apart by the i's dot and the letters round
  them); names with ( ) & + : were dropped whole; letters that touch are cut apart; the card's size is found from the
  line itself; a word that cannot be read is left out instead of the whole name.

## BCS NAV 1.6.0 (bcs-nav-d 0.9.0)

- The map off: the cluster is all BMW's own again. 1.5.0 kept its layers on the panel whenever Full was chosen, phone
  or no phone; any layer there makes the cluster take its right side (slot 0x200: the BC button's display) off, and
  our readouts stood over BMW's. Full size now goes on the panel only while bcs-nav-map says the phone's map is live
  (status.json), and leaves it 2 s after the map goes (the renderer lets the panel go 3 s later).
- The speed drawn after BMW's own (measured from the car's photo): squared digits, a small grey unit on their base
  line, the thin line under them; the on-board computer page its mirror image at the right.
- The driving mode and gear are gone: the cluster's own stay in its bottom bar.
- The app: no "Speed & gear in full size" switch and no "On-board computer" arrows; "HUD size & position" in the right
  column, always there. The gear, MDrive and FES signals are no longer read.
- Limit: while the full-size map is on, the cluster still takes its own right side off; the page drawn there is ours.

## BCS NAV 1.5.0 (bcs-nav-d 0.8.0)

- Full size's right side follows the BC button: under the driving mode and gear, the on-board computer page the
  cluster shows (range, average consumption, average speed, trip distance, trip time, date, oil temperature). The
  app reads KombiIF's BC selection (statusActivationInstrumentPackBC) and values, CDS's oil temperature, and the
  BC button on the turn signal lever where the selection is not read (Cockpit+'s decoding); each new selection
  number is the next page, a number seen before is its page, and what was learned is kept. Where the car's list
  differs, the app's "On-board computer" arrows set the page shown and learning starts again from it.
- Drawn as the cluster draws them: no boxes or lines, a soft shade behind each side, and a distance-field font
  (Inter Display SemiBold) sharp from the 26 px labels to the 80 px speed.
- Fix: 1.4.0's gear and driving mode would not have shown: the app had not declared VehicleInformation, MDrive and
  FES in app.json "signals" (the kit reads only declared interfaces). Declared now, with KombiIF, CDS and Light.
## BCS NAV 1.4.0 (bcs-nav-d 0.7.0)

- Full size draws the car's speed (left) and driving mode and gear (right), where the cluster has its own: it takes
  them off while the full-size map is on the panel. The app reads them (vitals.js: Vehicle2's speed,
  VehicleInformation's gear, FES's driving mode, MDrive's S/M program; Cockpit+'s decoding) and sends them on a
  change, at most 4 a second; bcs-nav-d draws them with bcs-nav-render's text layers (one font atlas from Inter
  Display, a speed change sends its digits). The app's "Speed & gear in full size" (on by default).
- HUD: the turn card and ETA where the HUD shows (its top rows and the rows under y 355 are not seen): at the right,
  ending at y 355, 1.2x at the standard size; the HUD page's size keys scale it, its arrows move it.
## BCS NAV 1.3.3

- Turn BCS NAV off (and on) from its app: patchd's bcs-power stops and disables all BCS NAV services (not patchd,
  its recovery, journal or logs), with the boot units that patch CarPlay and Android Auto (both as they ship after the
  next head-unit start), and enables and starts cluster-render again where installed, so other developers' cluster
  themes can use the cluster. Kept across starts (/var/opt/bcs-nav-map/power-off; applied again at patchd's start).
  Also from SSH: node /var/opt/bcs-nav-map/current/patchd.js bcs-power off|on. The app: "Turn off" (a second press
  within 4 s), and an off page with "Turn on BCS NAV".
## BCS NAV 1.3.2

- Normal size: the turn card and ETA drawn by bcs-nav-d from whichever source has the turn (BCS NAV Map's
  card.json or the guide); BCS NAV Map's own card on the map did not show on the car, and it no longer draws one
  (turn_card_draw = 0; its manoeuvre, guidance and card.json unchanged).
- HUD: the turn card and ETA at the bottom right, as big as before (the top middle distracted the driver).
- The app's HUD size & position keys work with the HUD set to Off while the turn card shows there (greyed before).
## BCS NAV 1.3.1

- Full size works: the host's part is in the map target's own pixels (1088x480: rows 50-410), as Cockpit+'s; 1.3.0
  sent the stream's 1632x540 and the renderer refused it (the app said "asked"). A refused host now shows in the
  app with its reason. A service test against the real renderer covers it.
- The turn card and ETA 36 px lower, under the cluster's M logo (normal and full size).
- Normal size: when only the navigation's guidance (bcs-nav-guide) has a turn, bcs-nav-d draws its card on the map
  where BCS NAV Map's would be (full size and the HUD showed it; the normal map did not).
## BCS NAV 1.3.0

- Full size is Cockpit+'s full view (Hyperionism/idrive7-cockpit-plus, native/fullview-patch.js): the phone's
  cluster stream at 1632x720 with its safe area 560x500+536+110 (CarPlay asked for it by patchd; its physical size
  scaled so iOS stays @2x), hosted on the panel at 144,76 1632x540 with the rows outside the dials' contour cut at
  the source, drawn through the renderer's KOMBI4 dial mask (mask_mode 1, its fade 36 / 52 / 84 px: the app's edge
  choice, tight by default), discarded where hidden: no erase layer over the map any more. Normal size scales and
  crops the same stream into the 1088x480 slot (Cockpit+'s native zoom, 1.4x).
- No side windows (black on the car: the cluster draws nothing under a full-size map).
- The turn card's impulse: one swell when it turns amber (300 m) and one when it turns red (100 m), easing back
  without bouncing (was a repeating lub-dub).
- The map's arrow (for the turn after a held one with CarPlay hidden) read in full size too; its positions mapped
  onto the 1632x720 stream.

## 0.20.2 (BCS NAV 1.2.2)

- With CarPlay off the centre screen: after the held turn is passed, the next turn's side from the white arrow Waze
  draws on the cluster map (read once a second), once steady for 3 s, only inside that hold (waze_hold.h).
- A probe: CarPlay's screen streams' rates in the log every 10 s with the Waze card's state (carplay_streams.h,
  one sock_diag query; carplay_stream_log = 0 turns it off), to learn whether the phone keeps sending the centre
  screen's picture while CarPlay is hidden.
## 0.20.1 (BCS NAV 1.2.1)

- Waze's ETA: the whole centre screen is converted for the reader (0.20.0 converted only its top 260 rows, so the
  arrival box, lower down, was never seen). 12-hour times kept as Waze shows them ("2:29").
- Waze's turn held while CarPlay is off the centre screen (BMW's menus open): counted down by the car's speed
  (speedd) until the turn is passed, CarPlay shows again, or hud_bg_hold_s (src/waze_hold.h).
- Waze's roundabouts read: a ring in the card's icon is a roundabout, its exit's direction from the arm leaving
  the ring, its exit's number from inside the ring; drawn clockwise when the card is on the right (right-hand
  drive: traffic keeps left).
## 0.20.0 (BCS NAV 1.2.0)

- Waze's card found wherever it is: right-hand-drive cars have it on the right of the centre screen (by the dock),
  where 0.19 never looked; it read arrows off Waze's map on the left instead (a turn card without a route). The
  card is located by its black top band; no such band, no reading.
- Distance and street read with templates shipped in the package (hud-templates/, rendered from Inter Display
  Bold, OFL): they read the test images of real SF Pro cards exactly. No Apple font needed.
- Waze's arrival box (its time and time left) read under the card: our turn card's ETA.
- Waze's card is our own cluster card's manoeuvre (it was BMW's guidance box's only), unless Apple Maps' or
  Google Maps' own guidance is on.
- Roundabouts where traffic keeps left (Malaysia, Singapore): drawn clockwise with their exit, and the exit's
  number before the road ("2nd exit, Jalan Ipoh"); they were a plain mark.
## 0.19.1 (BCS NAV)

- Fix: 0.19.0 did not start (no map: "Waiting for the phone", the update shown as Failed). Its new Waze settings
  were not among the known keys, and the settings loader refuses an unknown key. They are now defined, and a
  wrong Waze setting turns Waze turns off instead of stopping the map.
## 0.19.0 (BCS NAV)

- Waze's turns: the CarPlay card iOS draws for Waze is read off the centre screen (the unit's winston-grabber,
  4 a second) and passed to the navigation by the new bcs-nav-map-hudguide service (ProjectedModeGuiding), as
  carplay does for Apple Maps and Google Maps; so BMW's HUD arrows and BCS NAV's turn card and ETA show Waze's
  turns. The speed service bcs-nav-map-speedd keeps the last turn counting down while CarPlay is hidden. The
  distance and street need templates in /var/opt/bcs-nav-map/hud-templates (tools/hud_font_templates.py);
  without them the arrow shows alone.
- On install, JustAnotherPU's Waze HUD tool (jap-waze-on-cluster) is taken over as Maps on cluster is.
## 0.18.2 (BCS NAV)

- The turn card and the ETA strip on the map are 1.35 times as big, the strip right under the card at the top: at
  the bottom (0.18.0) it covered the phone's position arrow.
## 0.18.1 (BCS NAV)

- The status has "guidance": where the turn card's directions come from (the phone's hook: open, datagrams; the
  car's route box: offered, notifications; guiding, provider, the cluster's navigation view, the card shown), for
  BCS NAV's page: on the car (1.0.2) a route in Waze gave no card.
- The app's example card has an arrival time, time left and distance, so the ETA strip shows with it.
## 0.18.0 (BCS NAV)

- The turn card is see-through glass now (the map shows through it), its thin edge in the turn's colour, the arrow
  bare, the distance big, the road under it, the bar over the last 500 m; always at the top of the map while a
  route runs (no Below any more).
- An ETA strip at the bottom of the map: "14:58 ETA | 27 min | 18 km", each part where known. The distance left is
  read, best effort, from the navigation's finalDestinationInfo and shown only where it agrees with the time left
  (arrival.h distance_left; the log has each value and whether it was kept).
- card.json beside status.json (/run/bcs-nav-map/card.json, bcs_card_file.h): the card shown, with its pixels and
  the ETA strip's, for bcs-nav-d's HUD card and full-size map.
## 0.17.1 (BCS NAV)

- Send logs to BCS: the logs service takes {"cmd":"send"} from BCS NAV, saves the logs, cuts the newest archive to
  text (at most 200 KB: the status, the probe, the incidents and the newest lines of the logs) and posts it to BCS's
  log relay, then answers the relay's code (bcs_report.js).
- BCS NAV sets the HUD map's size and place from its own HUD page.

## 0.17.0 (BCS NAV)

- BCS fork of waze-on-cluster as bcs-nav-map (BCS-FORK.md).
- The turn card redesigned: a dark glass plate with a neon edge in the turn's colour (cyan, teal within 500 m, amber
  within 300 m, red within 100 m), the arrow on a tinted tile, the distance in that colour from 300 m, and a thin bar
  under the text that fills over the last 500 m.
- The card beats like a heart (src/heartbeat.h): 2 beats entering 500 m, 3 entering 300 m, every 0.9 s within 100 m
  until the turn.
- Installing it turns off Robert Nisipeanu's Maps on cluster and cluster-render if they are still on the unit.
## Unreleased

## 0.16.6

CarPlay and Android Auto maps skip extra picture conversions above 30 fps
by default and ask the renderer to reduce map traffic on the cluster link.

## 0.16.5

Save logs shows whether CarPlay's or Android Auto's audio glitches come with
the cluster map's stream, the car's Wi-Fi or the head unit's CPU:

- `samples.log`: once a second, for the last hour or so, the cluster
  stream's bytes, packets, frames, largest frame, queue wait and losses,
  the map's pictures and bcs-nav-render's upload, each P2P interface's and
  wlan1's traffic and errors, and the CPU time and run-queue wait of
  carplay's, aapd's, the AVB stream handler's, the ALSA routing adapter's
  and the tool's own threads, with which interface CarPlay and Android Auto
  use, the Wi-Fi band, the map's state and every process restart. It is
  kept in RAM only, never on the eMMC.
- `patchd-logs.json` (`audio`): CarPlay's and Android Auto's own lines
  about audio glitches, underruns, lost and late packets and
  retransmissions, with their times.

The head unit's log daemon (DLT) takes a reader only while its tracing is
on, so while a wireless CarPlay or Android Auto session runs the patch
service keeps tracing on and raises only that app's Cinemo log contexts to
INFO; every other app logs as it does. Both go back 25 s after the session
ends. **Start capture** works as it does, also during a session.

## 0.16.4

On iDrive 7, Android Auto's connection to the phone lets its receive
buffer grow with the traffic, so the main and cluster map video and the
audio keep up while the map pans. It takes effect the next time Android
Auto starts.

## 0.16.3

The shutdown checks for CarPlay and Android Auto run together and wait up to half a second for service status. A slow check leaves the other service’s recovery record intact.

## 0.16.2

CarPlay and Android Auto ask the phone to send the cluster map at most 30
frames a second, the most the cluster shows, instead of up to 60, to save
Wi-Fi the phone's audio goes over. Like any change of the patch, it takes
effect when CarPlay or Android Auto next starts. A build where it does not
apply gets the rest of the patch without it.

For the Store's anonymous usage statistics, the tool keeps the patch state
of the CarPlay and Android Auto builds it reads in memory (not on the
eMMC): each build's version, a short fingerprint, whether it can be
patched, and which edits it takes, with why for each one it does not;
for Android Auto also what the patch does to its aapd.conf. It is read
shortly after each head-unit start, so every start reports, whether or
not the app is opened.

## 0.16.1

Reading CarPlay's guidance for the turn card cannot crash CarPlay. On a
CarPlay build where it does not find what it expects, CarPlay runs as it
ships and the turn card shows the navigation's route box.

## 0.16.0

The turn card shows the phone's own next manoeuvre, from CarPlay's and
Android Auto's guidance as carplay and aapd receive it, whatever the
cluster's central display area is set to (Off and Assisted Driving View
included). The patch in memory passes it on to the tool. While the
navigation names no phone as guiding, or that phone's guidance doesn't
come, the card falls back to the navigation's route box, and only then does
the status line name the setting that keeps the card empty.

## 0.15.3

While the turn card is on, its map shows on the cluster and the navigation
guides, the status line names the cluster setting that keeps the card
without manoeuvres: the central display area set to Off or Assisted Driving
View (`"turn_card_blocked":"off"` or `"assisted_driving_view"`).

## 0.15.2

The turn card writes road names in Korean, Japanese, Chinese (Simplified and Traditional), Hebrew, Arabic, Persian, Thai, Georgian and Armenian where it showed question marks: Arabic joined, Hebrew and Arabic right to left. Each script's letters are read from its own file the first time a road name needs them. Their fonts' licence (SIL Open Font License 1.1) is installed with the tool.

## 0.15.1

With the map on both the cluster and the HUD, the moving HUD map goes as packed blocks while the upload to the cluster is short, so the cluster map keeps more of its frame rate: at 2500 KB/s about 7 frames a second instead of about 5, with the HUD at its 10. The HUD alone still goes exact.

## 0.15.0

A turn card shows the next manoeuvre, the arrival time and the time left
over the cluster map while the BMW navigation guides, CarPlay's guidance
included: a turn, a fork, a roundabout's exit or the destination, with the
distance and the road. It is at the top of the map unless the app's Turn
card says Below the arrow or Off; until a place is chosen there, Android
Auto's map, which draws its own turn card, gets none. The card never keeps
the cluster's map slot by itself: it shows only while the map's video does.
The arrival time shows only where it agrees with the car's clock plus the
time left, or as that sum where the phone's is a time zone off; otherwise
the card has none. Its font's licence (Apache-2.0) is installed with the
tool.

Apple Maps, Google Maps, Waze and Yandex Maps put the car's arrow in the
middle of the cluster map: CarPlay's patch gives the phone a narrow safe
area down the middle of the map (8x368 at 534,72) and asks it for the map
alone, without its own turn card or arrival time. On a carplay build where
the patch cannot ask for the map alone, the safe area is 504x368 at 286,72.
An update plans the patch with the safe area for its build; one set with
`--safe` is kept.

## 0.14.33

`kombi-net.txt` is collected when you press Save logs; like the rest of the archive it is gathered in RAM and reaches the head unit's flash only inside the saved archive.
The log file on the head unit's flash takes at most 512 bytes a second (64 KB in reserve), so no run of repeated lines can wear it; the journal still gets every line.

## 0.14.32

Save logs adds `kombi-net.txt`: the head unit's link to the cluster as it was when the Logs page opened (a ping of the cluster, the IPsec associations and counters, the sockets to it and vsomeipd's lines about its services), so a report of the map going with "display service not available" shows whether the cluster still answers.

## 0.14.31

On the F Series HUD (480x240, seen on a Z4 G29 and a 1 Series F40), the HUD map's Standard size is 57 % of the HUD's width, centred with room around it: not cut off at the edges, Position moves it in every direction and Size makes it larger and smaller.

## 0.14.30

Boot recovery's watcher and the journal keeper, which run all the time, are native (Rust): each needs a few MB of memory where it needed about 50, less CPU, and keeps the same files. So are the boot checks that run before CarPlay and Android Auto start, which take milliseconds instead of starting Node.

## 0.14.29

The cluster coding is read as the head unit's own software publishes it, not from a fixed place in the coding data, so cars whose coding data is laid out differently (older software, other coding versions) are recognised as the cluster they are coded with. Save logs names the cluster the same way.

On head-unit software without vsomeip 3 (2019 software), Maps on cluster says Not supported on this head unit and patches nothing.

## 0.14.28

Android Auto started again after a crash keeps touch and iDrive controller input.

## 0.14.27

A patch stays on through normal drives and the Store's restarts: a start in which CarPlay or Android Auto ran its patch healthy for a minute counts as a good start, with or without a shutdown record and whatever the head unit's clock read, unless a crash restarted the head unit, and a restart the Store asks for never counts. Boot recovery turns a patch off after five failed starts (three for a patch not yet proven on the car), and at CarPlay's second crash it sees in one start (the first for a patch not yet proven). Restart loops are caught: crashes, restart records, and starts that reset before the patch ran a healthy minute.

## 0.14.26

The HUD map fits the F Series HUD (480x240) once the cluster renderer finds it: the map is placed again for the HUD size the renderer reports when it reconnects.

## 0.14.25

When the car's clock is behind the time the deploy tool last wrote the head unit's restart list (the clock was set back, or reset by a battery disconnect), CarPlay starts again after something other than the tool killed it (such as running out of memory), and Android Auto after it ends, instead of staying off until the next start.

## 0.14.24

On cold starts where the head unit's wall clock is set a few seconds into boot, boot recovery waits briefly for the clock before counting the previous start and arming the patch, so normal parked stops with no shutdown record stay recognised and do not remove a working CarPlay or Android Auto patch.

## 0.14.23

The cluster and HUD map flush late paced frames and idle frames on time on iDrive 7 instead of waiting for the next packet to arrive.

## 0.14.22

Maps on the cluster and HUD use less CPU, memory, and flash wear while streaming and idling, with faster HUD and hosted-map scaling, smaller installed binaries, and fixes for mismatched-size frames, hosted-map scaling warnings, and Save logs memory spikes.

## 0.14.21

The cluster and HUD map update with lower latency and less CPU and flash wear, and installing or updating patches runs faster and handles clock jumps more reliably.

## 0.14.20

Android Auto reads the copy of aapd.conf with the cluster geometry in
place of `/etc/aapd.conf` without a change to aapd's code, so an aapd
build whose path to that file looks different is no longer refused.
Android Auto is refused only where a part the map needs is not found;
an aapd build whose place to ask for the map again on reconnect is in a
form the patch does not know is patched without it. A downgrade to an
earlier release leaves Android Auto as it ships until that release plans
its own patch.

## 0.14.19

A car whose cluster coding cannot be read is patched as a car coded 7,
on trial. A car coded otherwise is not patched and its Status says why:
on a cluster coded 9 or 10 CarPlay and Android Auto show the map
themselves (`Built in`; an earlier patch of ours goes back so theirs
takes over), a car coded 0 has no cluster display, and on any other
cluster the map's slot, made for the one coded 7, does not fit. A patch
made for another coding than the car now reads is planned again at the
next head-unit start, and on such a car it goes. After a car software
update replaces CarPlay or aapd, they run as they ship until the next
install or Patch, which drops an earlier release's backup of the
replaced build and patches the new one.

Android Auto is patched on aapd builds without the place where the map
is asked for as the phone sets the cluster display up. There, the map
does not come back after the phone reconnects until a route starts it.

## 0.14.18

On a car not coded for the CarPlay cluster map, a map patch that CarPlay's
Patch button applied with a release before 0.11.0 stays on after updating;
it showed `Not supported on this car` until Patch was pressed again.

A patch stays on when the head unit goes off with no shutdown record (a
power cut, or a switch-off whose record was lost) and stays off 3 minutes
or more, also after a short drive; a patch that keeps the head unit
restarting is still removed. Save logs includes a log of how
each head-unit start was counted, kept across restarts.

## 0.14.17

While the map is not seen (the cluster showing other content in its
slot or the slot locked, the HUD giving way to BMW's lists, or the app
hosting it hiding it, also a cluster theme on a page without the map),
the head unit makes one map picture a second instead of one for every
frame and sends none, and the HUD map is not scaled. The phone's stream is
still decoded, so the map is back with its newest picture the moment it
is seen again; with the bcs-nav-render released with it, that picture is
the first one the cluster draws.

## 0.14.16

A map setting the app saves for one driver profile goes into that
profile's settings only; one made for another driver than the one in use
is not saved. While any driver has own settings, a map setting from an
earlier Maps on cluster is not saved either: update the app. Settings
saved by earlier versions stay as they are.

## 0.14.15

The map service runs in the head unit's slice for standard services, level
with the HMI.

## 0.14.14

Android Auto: Patch, Remove patch, Zoom and the turn card take effect at
the next head-unit start (**Restart head unit**), so Android Auto's
touchscreen and iDrive controller keep working after them. Several can be
changed before that restart; changing one back to what already runs leaves
nothing waiting.

## 0.14.13

The patch and recovery services run in the head unit's slice for standard
services, and the journal keeper in its slice for background work, so none
of them takes CPU time ahead of the HMI.

## 0.14.12

The tests build with the cluster renderer's iDrive 7 log-level handling
left out, as the map feed test does not use it. Nothing changes on the car.

## 0.14.11

The map's frames go to the cluster renderer through shared memory where
the renderer takes them, which takes less CPU for each frame. The receive
and decode threads wait without waking while no stream comes.

## 0.14.10

The tests run at once: `make test` takes about a minute and a half instead
of about 18, with the same checks. Nothing changes on the car.

## 0.14.9

Building from source retries a failed package download and shows its
error.

## 0.14.8

The tests remove their temporary files and stop the processes they start
however a run ends, also when it fails or is interrupted.

## 0.14.7

CarPlay's cluster map works on cars where removing or updating
another CarPlay safe-area tool left `Changed by another tool`; restart the
head unit after updating.

## 0.14.6

Uses about 10 MB less of the head unit's memory: the diagnostic DLT
capture now runs inside the patch service instead of a service of its own.
Boot recovery and the journal keeper stay separate.

## 0.14.5

A cluster theme app that draws with layers only can show the map inside its
theme, under its frame and readouts, with a bcs-nav-render release after 0.8.1. The
map goes back to its own place when the theme hides, ends it or exits.
The map's layer says it is the hosted map, so the theme's frame stays over
it. A host whose place the map cannot be drawn in leaves the map in its
own place. Nothing else changes.

## 0.14.4

The rollback and Android Auto tests pass when run side by side or on a busy
machine, and the rollback test also checks this version as the release it
becomes.

## 0.14.3

The patch checks the places it edits, not the whole file: a carplay or
aapd of a known version whose file differs only elsewhere, as on another
firmware image, gets the cluster map like any other. Save logs shows which
part of such a file differs.
A patch you removed with Remove patch stays removed after a car software
update too, until you press Patch. A version whose patch fails its own
check is not tried again at each head-unit start.

## 0.14.2

Installing or updating turns the CarPlay and Android Auto map patches on
by itself for every car software version it can check, with no Patch press
and no more `Untested version`; a version new to your car is removed again
by itself if the head unit then fails to start. A patch you removed stays
removed.

## 0.14.1

The Wi-Fi band test waits for each sample to finish, so it passes on a
busy machine too.

## 0.14.0

Android Auto: the cluster map starts at every connection, also after you
leave the car and get back in, without a route planned.

## 0.13.0

Android Auto's cluster map patch is applied in aapd's memory each time it
starts, as CarPlay's is: `/usr/bin/aapd` and `/etc/aapd.conf` stay as they
ship. Updating from an earlier version puts the original files back and
keeps the map, your zoom and turn-card settings included.

## 0.12.1

The rollback tests treat 0.11.0 and later as releases that patch CarPlay in
memory.
A map shown inside another app's scene on the cluster appears as soon as
its picture is ready, including when that app shows it again while the map
is still.

## 0.12.0

While another app's content on the cluster asks for upload bandwidth
(bcs-nav-render's `others_fps`), the map runs at the lower frame rate it
asks for and makes no more pictures than that, and goes back to its own
rate when that app hides its content or exits.

## 0.11.0

CarPlay's cluster map patch is applied in CarPlay's memory each time it
starts, and `/usr/bin/carplay` stays as it ships: no write of the system
partition to patch, remove or recover it. Updating from an earlier version
puts the original file back and keeps the map, with at most one head-unit
restart; where CarPlay already runs the earlier patch, none.

## 0.10.12

The diagnostic journal is kept in memory and written to storage only around
failures and at shutdown, which greatly reduces writes to the head unit's
storage.

