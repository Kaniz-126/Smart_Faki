// TFT_eSPI settings for the Smart Attendance terminal.
// COPY THIS FILE OVER: Documents\Arduino\libraries\TFT_eSPI\User_Setup.h
// (Arduino compiles libraries separately, so these settings cannot live in the sketch.)

#define USER_SETUP_INFO "Smart Attendance 3.5in ILI9488 + XPT2046"

#define ILI9488_DRIVER  // if the picture or colours are wrong, this board may carry an ST7796: try ST7796_DRIVER

// Shared SPI bus (VSPI). The display's own SDO/MISO pin stays unconnected; MISO 19 is for touch and RC522.
#define TFT_MISO 19
#define TFT_MOSI 23
#define TFT_SCLK 18
#define TFT_CS   21
#define TFT_DC   22
#define TFT_RST   4
#define TOUCH_CS 13

#define LOAD_GLCD
#define LOAD_FONT2
#define LOAD_FONT4

#define SPI_FREQUENCY       27000000
#define SPI_READ_FREQUENCY  16000000
#define SPI_TOUCH_FREQUENCY  2500000

// The RC522 shares this bus: transactions keep the two drivers from talking over each other.
#define SUPPORT_TRANSACTIONS
