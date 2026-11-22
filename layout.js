/* Form yerleşimi (mm, A4 sol-üst köşe orijin). Köşe işaretleri: TL,TR,BL kare; BR daire (merkez koordinatları).
   number.orient: 'cols' = basamaklar sütun, rakamlar (0-9) satır [Öğrenci No kutusu gibi]; 'rows' = basamaklar satır, rakamlar sütun. */
const LAYOUT={"markers": {"TL": [12, 12], "TR": [198, 12], "BL": [12, 285], "BR": [198, 285]}, "number": {"x0": 73, "dx": 8, "y0": 58, "dy": 6.4, "orient": "cols"}, "answers": {"x0": [28, 90, 152], "dx": 8, "y0": 135, "dy": 11, "perBlock": 10, "total": 25, "opts": 5}, "r": 2.4, "name": {"x0": 46, "y0": 24, "x1": 188, "y1": 36}};
if(typeof module!=='undefined')module.exports=LAYOUT;
